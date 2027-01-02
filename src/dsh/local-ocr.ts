// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { win32 } from 'node:path'
import type { Readable, Writable } from 'node:stream'

export type TextLocation =
  | {
      x: number
      y: number
      width: number
      height: number
      imageWidth: number
      imageHeight: number
    }
  | 'ambiguous'
  | 'missing'
  | 'unavailable'

// The helpers receive one ASCII line of base64 labels and screenshot bytes.
// Match full recognized lines in the child so arbitrary desktop text never
// reaches the agent. Return only matching pixel bounds, in original pixels.
// WinRT reads small labels more reliably on a 2x decode, in a single pass.
const windowsBridge = String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$engines=@{}
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$engineType=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$decoderType=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$bitmapType=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$resultType=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$awaiter=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation'+[char]96+'1')
} | Select-Object -First 1
function Resolve-RecognitionTask($op,[Type]$type) {
  $task=$awaiter.MakeGenericMethod($type).Invoke($null,@($op))
  $task.GetAwaiter().GetResult()
}
function ConvertTo-LineName([string]$s) {
  ($s.Trim().Normalize() -replace '(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])','')
}
function Get-LineRect($line, $width, $height, $scale) {
  $left=$width*$scale; $top=$height*$scale; $right=0; $bottom=0
  foreach($word in $line.Words) {
    $r=$word.BoundingRect
    $left=[Math]::Min([double]$left,[double]$r.X)
    $top=[Math]::Min([double]$top,[double]$r.Y)
    $right=[Math]::Max([double]$right,[double]($r.X+$r.Width))
    $bottom=[Math]::Max([double]$bottom,[double]($r.Y+$r.Height))
  }
  return [int[]]@([Math]::Floor($left/$scale),[Math]::Floor($top/$scale),[Math]::Ceiling($right/$scale),[Math]::Ceiling($bottom/$scale))
}
# WinRT can miss short labels on low-contrast controls. Stack two contrast
# bands and the original in one bounded bitmap for one recognition pass.
function New-ContrastBands($memory,$w,$h) {
  Add-Type -AssemblyName System.Drawing
  $inputCopy=[IO.MemoryStream]::new($memory.ToArray(),$false)
  $encoded=[IO.MemoryStream]::new()
  try {
    $original=[Drawing.Bitmap]::new($inputCopy)
    $sheet=[Drawing.Bitmap]::new($w,($h*3))
    $canvas=[Drawing.Graphics]::FromImage($sheet)
    $mask=[Drawing.Imaging.ImageAttributes]::new()
    $gray=[Drawing.Imaging.ColorMatrix]::new()
    $gray.Matrix00=$gray.Matrix01=$gray.Matrix02=0.30
    $gray.Matrix10=$gray.Matrix11=$gray.Matrix12=0.59
    $gray.Matrix20=$gray.Matrix21=$gray.Matrix22=0.11
    $mask.SetColorMatrix($gray)
    $canvas.Clear([Drawing.Color]::White)
    $canvas.DrawImageUnscaled($original,0,2*$h)
    $y=0
    foreach($threshold in @(0.68,0.85)) {
      $mask.SetThreshold([single]$threshold)
      $area=[Drawing.Rectangle]::new(0,$y,$w,$h)
      $canvas.DrawImage($original,$area,0,0,$w,$h,[Drawing.GraphicsUnit]::Pixel,$mask)
      $y+=$h
    }
    $sheet.Save($encoded,[Drawing.Imaging.ImageFormat]::Png)
    $encoded.Position=0
    return $encoded
  } finally {
    foreach($owned in @($mask,$canvas,$sheet,$original,$inputCopy)){if($owned){$owned.Dispose()}}
  }
}
function Find-FrameText([string]$request) {
  $parts=$request.Split(',')
  $targets=@(foreach ($part in $parts[0..($parts.Count-2)]) {
    ConvertTo-LineName ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($part)))
  })
  $lang=if(($targets -join '') -match '[\u3400-\u9fff]'){'zh'}else{'en'}
  if (!$engines[$lang]) {
    $preferred=$engineType::AvailableRecognizerLanguages | Where-Object {$_.LanguageTag -like ($lang+'-*')} | Select-Object -First 1
    $engines[$lang]=if($preferred){$engineType::TryCreateFromLanguage($preferred)}else{$engineType::TryCreateFromUserProfileLanguages()}
  }
  if (!$engines[$lang]) {return 'unavailable'}
  $bytes=[Convert]::FromBase64String($parts[-1])
  $memory=[IO.MemoryStream]::new($bytes,$false)
  $stream=[IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
  $bitmap=$null
  try {
    $decoder=Resolve-RecognitionTask ($decoderType::CreateAsync($stream)) $decoderType
    $w=[int]$decoder.PixelWidth
    $h=[int]$decoder.PixelHeight
    $max=[Math]::Max($w,$h)
    if ($max -gt $engineType::MaxImageDimension -or $w*$h -gt 16777216) {return 'unavailable'}
    $bands=1
    if($w*$h -le 2200000 -and $h*3 -le $engineType::MaxImageDimension -and
        ($targets -match '^[\u3400-\u9fff]{1,2}$')) {
      $packed=New-ContrastBands $memory $w $h
      $stream.Dispose()
      $memory.Dispose()
      $memory=$packed
      $stream=[IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
      $decoder=Resolve-RecognitionTask ($decoderType::CreateAsync($stream)) $decoderType
      $bands=3
    }
    $scale=if ($max -le 1920 -and $w*$h*$bands -le 4194304 -and [Math]::Max($w,($h*$bands))*2 -le $engineType::MaxImageDimension){2}else{1}
    $transform=[Windows.Graphics.Imaging.BitmapTransform,Windows.Graphics.Imaging,ContentType=WindowsRuntime]::new()
    $transform.ScaledWidth=$scale*$w
    $transform.ScaledHeight=$scale*$h*$bands
    $bitmap=Resolve-RecognitionTask ($decoder.GetSoftwareBitmapAsync(
      [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
      [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied,
      $transform,[Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation,
      [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) $bitmapType
    $result=Resolve-RecognitionTask ($engines[$lang].RecognizeAsync($bitmap)) $resultType
    # WinRT reports bounds in deskewed space when the text is rotated.
    if($result.TextAngle){return 'unavailable'}
    $answers=@(foreach($target in $targets) {
      $out='missing'
      $seen=@{}
      $first=$null
      foreach($line in $result.Lines) {
        if(-not [String]::Equals((ConvertTo-LineName $line.Text),$target,[StringComparison]::Ordinal)){continue}
        $rect=Get-LineRect $line $w ($h*$bands) $scale
        $panel=[Math]::Floor($rect[1]/$h)
        $rect[1]-=$panel*$h
        $rect[3]-=$panel*$h
        if($panel -ge $bands -or $rect[3] -gt $h -or $seen[$panel]){ $out='ambiguous'; break }
        $seen[$panel]=$true
        if($first) {
          foreach($i in 0..3) {if([Math]::Abs($rect[$i]-$first[$i]) -gt 3){$out='ambiguous';break}}
          if($out -eq 'ambiguous'){break}
        } else {
          $first=$rect
          $out=($rect+@($w,$h)) -join ','
        }
      }
      $out
    })
    return $answers -join '|'
  } finally {
    if($bitmap){$bitmap.Dispose()}
    $stream.Dispose()
    $memory.Dispose()
    [Array]::Clear($bytes,0,$bytes.Length)
  }
}
while ($null -ne ($next=[Console]::ReadLine())) {
  try { $answer=Find-FrameText $next } catch { $answer='unavailable'; $Error.Clear() }
  $next=$null
  [Console]::Out.WriteLine($answer)
}
`

// A fixed OS-language bridge to the built-in Vision framework. Its bounding
// boxes use a bottom-left origin; convert to the same coordinates as WinRT.
const macBridge = String.raw`
ObjC.import('AppKit')
ObjC.import('Vision')
function clean(s) {
  return s.trim().normalize('NFC').replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'$1')
}
function run() {
  var input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  var parts = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding)).trim().split(',')
  function decode(s) { return $.NSData.alloc.initWithBase64EncodedStringOptions($(s), 0) }
  var data = decode(parts.pop())
  var labels = parts.map(function(s) {
    return clean(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(decode(s), $.NSUTF8StringEncoding)))
  })
  var bitmap = $.NSBitmapImageRep.imageRepWithData(data)
  var w = bitmap.pixelsWide, h = bitmap.pixelsHigh
  if (!w || !h || w*h > 16777216) return 'unavailable'
  var request = $.VNRecognizeTextRequest.alloc.init
  request.usesLanguageCorrection = false
  if (/[\u3400-\u9fff]/.test(labels.join(''))) request.recognitionLanguages = $(['zh-Hans', 'en-US'])
  var handler = $.VNImageRequestHandler.alloc.initWithDataOptions(data, $.NSDictionary.dictionary)
  if (!handler.performRequestsError($([request]), Ref())) return 'unavailable'
  var results = request.results
  var hits = labels.map(function() { return 'missing' })
  for (var i=0; i<results.count; i++) {
    var observation = results.objectAtIndex(i)
    var candidates = observation.topCandidates(1)
    if (!candidates.count) continue
    var candidate = candidates.firstObject
    var line = clean(ObjC.unwrap(candidate.string))
    var r = observation.boundingBox
    for (var j=0; j<labels.length; j++) {
      if (labels[j] !== line) continue
      hits[j] = hits[j] !== 'missing' || candidate.confidence < 0.6 ? 'ambiguous' :
        [Math.floor(w*r.origin.x), Math.floor(h*(1-r.origin.y-r.size.height)),
         Math.ceil(w*(r.origin.x+r.size.width)), Math.ceil(h*(1-r.origin.y)), w, h].join(',')
    }
  }
  return hits.join('|')
}
`

type Worker = ChildProcessByStdio<Writable, Readable, null>
let idle: Worker | undefined
let expiry: ReturnType<typeof setTimeout> | undefined

/** Keep WinRT initialized only briefly between observations. */
export function closeLocalOcr() {
  clearTimeout(expiry)
  idle?.kill()
  idle = undefined
}

function helper(): Worker | undefined {
  if (process.platform === 'darwin') {
    return watch(
      spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macBridge], {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      }),
    )
  }
  if (process.platform !== 'win32') return
  const reused = idle
  idle = undefined
  clearTimeout(expiry)
  if (reused && !reused.killed && reused.exitCode === null && reused.stdin.writable) return reused
  const exe = win32.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
  return watch(
    spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', windowsBridge], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    }),
  )
}

function watch(child: Worker) {
  // Error handlers also cover late pipe failures while the worker is idle.
  child.on('error', () => {})
  child.stdout.on('error', () => child.kill())
  child.stdin.on('error', () => child.kill())
  return child
}

function recognize(child: Worker, packet: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    let done = false
    let output = ''
    function stop() {
      finish('')
    }
    function read(chunk: Buffer) {
      output += chunk.toString('utf8')
      if (output.length > 256) return stop()
      if (output.includes('\n')) finish(output.trim())
    }
    function finish(value: string) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      child.stdout.off('data', read)
      child.off('close', stop)
      if (value && !signal.aborted && process.platform === 'win32' && !idle) {
        idle = child
        expiry = setTimeout(closeLocalOcr, 5000)
      } else child.kill()
      resolve(value)
    }
    const timer = setTimeout(stop, 8000)
    child.once('close', stop)
    child.stdout.on('data', read)
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) return stop()
    if (process.platform === 'win32') child.stdin.write(packet)
    else child.stdin.end(packet)
  })
}

export function decodeOcrLocations(value: string, count: number): TextLocation[] {
  const items = value.split('|')
  if (items.length !== count) return Array(count).fill('unavailable')
  return items.map((row): TextLocation => {
    if (row === 'missing' || row === 'ambiguous') return row
    if (!/^\d{1,5}(?:,\d{1,5}){5}$/u.test(row)) return 'unavailable'
    const [x, y, right, bottom, imageWidth, imageHeight] = row.split(',').map(Number)
    if (
      right <= x ||
      bottom <= y ||
      right > imageWidth ||
      bottom > imageHeight ||
      imageWidth * imageHeight > 16777216
    )
      return 'unavailable'
    return { x, y, width: right - x, height: bottom - y, imageWidth, imageHeight }
  })
}

export async function locateTexts(
  data: Uint8Array,
  targets: readonly string[],
  signal: AbortSignal,
): Promise<readonly TextLocation[]> {
  if (!targets.length || targets.length > 3) return []
  const unavailable: TextLocation[] = Array(targets.length).fill('unavailable')
  if (
    signal.aborted ||
    data.byteLength < 24 ||
    data.byteLength > 12 * 1024 * 1024 ||
    targets.some(
      (s) =>
        typeof s !== 'string' || !s.trim() || s.length > 80 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s),
    )
  )
    return unavailable
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (
    !(bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a) &&
    bytes.readUIntBE(0, 3) !== 0xffd8ff
  )
    return unavailable
  try {
    const packet =
      [...targets.map((s) => Buffer.from(s).toString('base64')), bytes.toString('base64')].join(',') + '\n'
    const child = helper()
    if (!child) return unavailable
    const result = await recognize(child, packet, signal)
    return signal.aborted ? unavailable : decodeOcrLocations(result, targets.length)
  } catch {
    return unavailable
  }
}

export async function locateText(
  data: Uint8Array,
  target: string,
  signal: AbortSignal,
): Promise<TextLocation> {
  return (await locateTexts(data, [target], signal))[0]
}
