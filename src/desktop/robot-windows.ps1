# SPDX-FileCopyrightText: 2026 geek-old-bai
# SPDX-License-Identifier: MIT
# https://github.com/geek-old-bai/dsh-xiaozhi-dive

# Windows PowerShell 5.1, STA. Static WPF markup only. No owner relationship
# with the Electron window: minimizing DSH must not minimize this surface.
param([switch]$SelfTest)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Runtime.InteropServices;

public static class DiveOverlay {
    // Read the UTF-8 pipe off the dispatcher. Each frame is a complete snapshot.
    static string latest;
    public static volatile bool Closed;
    public static string Read() { return Interlocked.Exchange(ref latest, null); }
    public static void StartReader() {
        var thread = new Thread(delegate() {
            try {
                using (var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false, true))) {
                    string line;
                    while ((line = reader.ReadLine()) != null)
                        if (line.Length > 0 && line.Length <= 4096) Interlocked.Exchange(ref latest, line);
                }
            } catch (IOException) {} catch (DecoderFallbackException) {}
            finally { Closed = true; }
        });
        thread.IsBackground = true;
        thread.Start();
    }

    [StructLayout(LayoutKind.Sequential)] public struct Point { public int X,Y; }
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Area,Work; public uint Flags; }
    [StructLayout(LayoutKind.Sequential)] struct BasicInfo {
        public IntPtr ExitStatus,Peb,Affinity,Priority,Pid,Parent;
    }
    delegate bool EnumProc(IntPtr hwnd, IntPtr parameter);
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h,int info,out BasicInfo result,int len,out int size);
    [DllImport("user32.dll")] static extern bool EnumThreadWindows(int thread,EnumProc callback,IntPtr parameter);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint id);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder name,int count);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref Point point);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point,uint flags);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr m,ref MonitorInfo info);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h,int i);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h,int i,int flags);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr m,int type,out uint x,out uint y);

    public static void DpiAware() {
        try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) {}
    }
    static IntPtr handle, host;
    static Process desktop;
    static bool HostWindow(IntPtr h, int pid) {
        uint owner;
        if (h == IntPtr.Zero || GetWindowThreadProcessId(h,out owner) == 0 || owner != pid ||
            !IsWindowVisible(h) || (GetWindowLong(h,-16) & 0x10000) == 0) return false;
        var cls = new StringBuilder(64);
        return GetClassName(h,cls,64) > 0 && cls.ToString() == "Chrome_WidgetWin_1";
    }
    // Only walk the launcher ancestry. Never read titles, content or the
    // unrelated windows that happen to be in front when the user switches.
    static void FindHost() {
        using (var me = Process.GetCurrentProcess()) {
            var process = me;
            for (int i=0;i<8;i++) {
                BasicInfo b; int bytes;
                if (NtQueryInformationProcess(process.Handle,0,out b,Marshal.SizeOf(typeof(BasicInfo)),out bytes)!=0) return;
                if (process != me) process.Dispose();
                process = Process.GetProcessById(b.Parent.ToInt32());
                string name = process.ProcessName.ToLowerInvariant();
                if (process.SessionId != me.SessionId ||
                    (name!="deepseek harness" && name!="electron" && name!="node")) { process.Dispose(); return; }
                if (name=="node") continue;
                IntPtr match = IntPtr.Zero, front = GetForegroundWindow();
                foreach (ProcessThread thread in process.Threads) {
                    EnumThreadWindows(thread.Id,delegate(IntPtr h,IntPtr unused) {
                        if (HostWindow(h,process.Id) && (match==IntPtr.Zero || h==front)) match = h;
                        return match!=front;
                    },IntPtr.Zero);
                    if (match!=IntPtr.Zero && match==front) break;
                }
                if (match!=IntPtr.Zero) { host=match; desktop=process; return; }
            }
        }
    }
    public static void Attach(IntPtr window) {
        handle = window;
        // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW, clear WS_EX_APPWINDOW.
        SetWindowLong(window,-20,(GetWindowLong(window,-20) | 0x08000080) & ~0x40000);
        try { FindHost(); } catch (Exception) { desktop=null; }
    }
    static Point anchor, origin;
    static double gripX=.5,gripY;
    static bool anchored,manual,dragged;
    static int threshold;
    static int Clamp(int value,int low,int high) { return Math.Max(low, Math.Min(value,high)); }
    // Physical pixels throughout, including monitors with negative origins.
    public static int[] Fit(int x,int y,double fx,double fy,int left,int top,int right,int bottom,uint dpi) {
        int w=Math.Min(right-left,(int)Math.Round(240*dpi/96.0));
        int h=Math.Min(bottom-top,(int)Math.Round(74*dpi/96.0));
        return new int[] {Clamp(x-(int)Math.Round(fx*w),left,right-w),Clamp(y-(int)Math.Round(fy*h),top,bottom-h),w,h};
    }
    public static void Place(double ax,double ay) {
        if (!manual && desktop!=null && !desktop.HasExited) {
            IntPtr front=GetForegroundWindow();
            if (HostWindow(front,desktop.Id)) host=front;
            Rect area; Point pos = new Point();
            if (HostWindow(host,desktop.Id) && !IsIconic(host) && GetClientRect(host,out area) &&
                area.Right>0 && area.Bottom>0 && ClientToScreen(host,ref pos)) {
                anchor.X=pos.X+(int)Math.Round(ax*area.Right);
                anchor.Y=pos.Y+(int)Math.Round(ay*area.Bottom);
                anchored=true;
            }
        }
        var monitor=MonitorFromPoint(anchor,2);
        var info=new MonitorInfo();
        info.Size=Marshal.SizeOf(typeof(MonitorInfo));
        if (!GetMonitorInfo(monitor,ref info)) return;
        var work=info.Work;
        if (!anchored) {
            anchor.X=work.Left+(work.Right-work.Left)/2;
            anchor.Y=work.Top;
            anchored=true;
        }
        uint dpi=96,dx,dy;
        try { if (GetDpiForMonitor(monitor,0,out dx,out dy)==0 && dx>0) dpi=dx; }
        catch (DllNotFoundException) {} catch (EntryPointNotFoundException) {}
        var next=Fit(anchor.X,anchor.Y,manual?gripX:.5,manual?gripY:0,work.Left,work.Top,work.Right,work.Bottom,dpi);
        Rect now;
        if (GetWindowRect(handle,out now) && now.Left==next[0] && now.Top==next[1] &&
            now.Right-now.Left==next[2] && now.Bottom-now.Top==next[3]) return;
        SetWindowPos(handle,new IntPtr(-1),next[0],next[1],next[2],next[3],0x0010 | 0x0200);
    }
    static double grabX,grabY;
    public static bool Press() {
        Rect r;
        if (!GetWindowRect(handle,out r) || !GetCursorPos(out origin) || r.Right<=r.Left || r.Bottom<=r.Top) return false;
        grabX=(origin.X-r.Left)/(double)(r.Right-r.Left);
        grabY=(origin.Y-r.Top)/(double)(r.Bottom-r.Top);
        threshold=Math.Max(4,(r.Right-r.Left)/48);
        dragged=false;
        return true;
    }
    public static bool Move() {
        Point cursor;
        if (!GetCursorPos(out cursor)) return true;
        if (!dragged && Math.Abs(cursor.X-origin.X)<threshold && Math.Abs(cursor.Y-origin.Y)<threshold) return false;
        dragged=manual=anchored=true;
        gripX=grabX; gripY=grabY;
        anchor=cursor;
        Place(.5,0);
        return true;
    }
}
'@

if (!$SelfTest) { [DiveOverlay]::DpiAware() }

# Keep text outside the XAML parser. The view box also scales WPF on hosts
# that use system DPI and don't pass WM_DPICHANGED through to managed code.
$markup = @'
<Viewbox xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Stretch="Uniform">
  <Grid Width="240" Height="74" TextOptions.TextFormattingMode="Display">
    <Grid.Resources>
      <Style TargetType="Button">
        <Setter Property="Focusable" Value="False"/>
        <Setter Property="Cursor" Value="Hand"/>
        <Setter Property="Template">
          <Setter.Value>
            <ControlTemplate TargetType="Button">
              <Grid>
                <Border Background="{TemplateBinding Background}" CornerRadius="16"/>
                <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                <Border x:Name="hover" CornerRadius="16" Background="#240075ff" Opacity="0"/>
              </Grid>
              <ControlTemplate.Triggers>
                <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="hover" Property="Opacity" Value=".52"/></Trigger>
                <Trigger Property="IsPressed" Value="True"><Setter TargetName="hover" Property="Opacity" Value="1"/></Trigger>
              </ControlTemplate.Triggers>
            </ControlTemplate>
          </Setter.Value>
        </Setter>
      </Style>
    </Grid.Resources>
    <Border Name="Shell" Margin="8,6,8,10" CornerRadius="18" Background="White" BorderBrush="#dee1e7" BorderThickness="1">
      <Border.Effect><DropShadowEffect Color="#182e60" BlurRadius="11" ShadowDepth="2" Direction="270" Opacity=".19"/></Border.Effect>
      <DockPanel Margin="6,0,4,0">
        <Button Name="Hide" DockPanel.Dock="Right" Width="22" Height="24" Background="Transparent">
          <Path Name="CloseGlyph" Stroke="#768399" StrokeThickness="1.5" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M1,1 L9,9 M9,1 L1,9"/>
        </Button>
        <Button Name="End" DockPanel.Dock="Right" Width="30" Height="30" Margin="4,0,1,0" Background="#e63748">
          <Path Fill="White" Data="M0,7 C0,3 5,1 10,1 C15,1 20,3 20,7 Q20,8 19,8 L15,8 Q14,8 14,7 L14,5 Q10,4 6,5 L6,7 Q6,8 5,8 L1,8 Q0,8 0,7Z"/>
        </Button>
        <Grid Name="Primary" Background="Transparent" Cursor="Hand">
          <Grid.ColumnDefinitions><ColumnDefinition Width="58"/><ColumnDefinition Width="*"/></Grid.ColumnDefinitions>
          <Canvas Width="56" Height="48" IsHitTestVisible="False">
            <Ellipse Canvas.Left="12" Canvas.Top="43" Width="32" Height="3" Fill="#304774dd"/>
            <Rectangle Canvas.Left="26.5" Canvas.Top="4" Width="3" Height="9" Fill="#4375dd"/>
            <Ellipse Name="Lamp" Canvas.Left="24" Canvas.Top="0" Width="8" Height="8" Fill="#367bff"/>
            <Ellipse Canvas.Left="25.5" Canvas.Top="1.3" Width="2.8" Height="2.8" Fill="#eeffffff"/>
            <Rectangle Canvas.Left="1.5" Canvas.Top="18.5" Width="53" Height="16" RadiusX="7" RadiusY="7" Stroke="#2455ba" StrokeThickness="1.8" Fill="#68a8ff"/>
            <Path Name="Ears" Stroke="#6ef5fb" StrokeThickness="2.5" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M5,23 V30 M51,23 V30"/>
            <Rectangle Canvas.Left="7" Canvas.Top="8.5" Width="42" Height="34" RadiusX="13" RadiusY="13" Stroke="#3864d1" StrokeThickness="1.7">
              <Rectangle.Fill>
                <LinearGradientBrush StartPoint="0,0" EndPoint=".2,1">
                  <GradientStop Color="#ffffff" Offset="0"/><GradientStop Color="#deefff" Offset=".72"/><GradientStop Color="#a4c7ff" Offset="1"/>
                </LinearGradientBrush>
              </Rectangle.Fill>
            </Rectangle>
            <Rectangle Canvas.Left="11" Canvas.Top="13" Width="34" Height="24" RadiusX="10" RadiusY="10" Stroke="#8cbcff" StrokeThickness="1">
              <Rectangle.Fill>
                <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
                  <GradientStop Color="#1b3973" Offset="0"/><GradientStop Color="#101a40" Offset="1"/>
                </LinearGradientBrush>
              </Rectangle.Fill>
            </Rectangle>
            <Path Stroke="#405e9c" StrokeThickness="1.4" StrokeStartLineCap="Round" Data="M15,20 Q16,16 22,16 H30"/>
            <Canvas Name="Eyes">
              <Path Name="OpenEyes" Stroke="#8defff" StrokeThickness="4.5" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M20,22 V25 M36,22 V25"/>
              <Path Fill="White" Data="M19,20.5 A1,1 0 1 1 18.9,20.6 M35,20.5 A1,1 0 1 1 34.9,20.6"/>
              <Path Stroke="#ff9dad" StrokeThickness="2" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M16.5,29 H18.5 M37.5,29 H39.5"/>
            </Canvas>
            <Path Name="Sleeping" Stroke="#91e8ff" StrokeThickness="2.2" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M17,24 Q20,27 23,24 M33,24 Q36,27 39,24 M27,30 H29"/>
            <Path Name="Smile" Stroke="#91e8ff" StrokeThickness="2" StrokeStartLineCap="Round" StrokeEndLineCap="Round" Data="M25,29 Q28,33 31,29"/>
            <Canvas Name="Thinking">
              <Ellipse Name="Dot1" Canvas.Left="17" Canvas.Top="23" Width="5" Height="5" Fill="#afe8ff"/>
              <Ellipse Name="Dot2" Canvas.Left="25.5" Canvas.Top="23" Width="5" Height="5" Fill="#ffcf74"/>
              <Ellipse Name="Dot3" Canvas.Left="34" Canvas.Top="23" Width="5" Height="5" Fill="#afe8ff"/>
            </Canvas>
            <Path Name="Voice" Canvas.Left="22" Canvas.Top="24" Stroke="#76ecff" StrokeThickness="1.8" StrokeStartLineCap="Round" StrokeEndLineCap="Round" RenderTransformOrigin=".5,.5" Data="M1,4 V5 M3.5,2 V7 M6,0 V9 M8.5,2 V7 M11,4 V5">
              <Path.RenderTransform><ScaleTransform ScaleY="1"/></Path.RenderTransform>
            </Path>
          </Canvas>
          <StackPanel Grid.Column="1" VerticalAlignment="Center" Margin="5,0,0,0" IsHitTestVisible="False">
            <TextBlock Name="Label" Foreground="#182743" FontSize="13" FontWeight="SemiBold" TextTrimming="CharacterEllipsis"/>
            <DockPanel Margin="0,2,0,0">
              <Ellipse Name="Indicator" Width="6" Height="6" Margin="0,1,5,0" Fill="#3172eb" DockPanel.Dock="Left"/>
              <TextBlock Name="Action" FontSize="11.5" Foreground="#316ae0" TextTrimming="CharacterEllipsis"/>
            </DockPanel>
          </StackPanel>
        </Grid>
      </DockPanel>
    </Border>
  </Grid>
</Viewbox>
'@
$view = [Windows.Markup.XamlReader]::Parse($markup)
$parts = @{}
foreach ($name in 'Shell','Primary','End','Hide','Label','Action','Indicator','Lamp','Ears','Eyes','OpenEyes','Sleeping','Smile','Thinking','Dot1','Dot2','Dot3','Voice','CloseGlyph') {
    $parts[$name] = $view.FindName($name)
    if (!$parts[$name]) { throw "Missing WPF element $name" }
}

$palette = @{
    off        = @('#657791','#a8b8ce','#9cefff')
    connecting = @('#a4640d','#ffc260','#ffcb65')
    armed      = @('#6552d1','#b7a5ff','#aebfff')
    listening  = @('#00836d','#4edfb9','#59f4ce')
    thinking   = @('#a4640d','#ffc260','#ffcb65')
    speaking   = @('#205ed2','#84bfff','#76eaff')
    muted      = @('#62738b','#b0bed0','#accced')
    error      = @('#c5314b','#ff91a4','#ff95a8')
}
function Test-DiveRatio($value) {
    return (($value -is [int] -or $value -is [long] -or $value -is [double] -or $value -is [decimal]) -and $value -ge 0 -and $value -le 1)
}
function Read-DiveFrame([string]$line) {
    try { $data = $line | ConvertFrom-Json -ErrorAction Stop } catch { return }
    if ($data -isnot [PSCustomObject] -or $data.state -isnot [string] -or !$palette.ContainsKey($data.state) -or
        $data.active -isnot [bool] -or $data.enabled -isnot [bool] -or $data.dark -isnot [bool]) { return }
    foreach ($key in 'label','action','hangup') {
        if ($data.$key -isnot [string] -or $data.$key.Length -gt 160 -or $data.$key -match '[\p{Cc}\u202a-\u202e\u2066-\u2069]') { return }
    }
    if (!(Test-DiveRatio $data.anchorX)) { Add-Member -InputObject $data -NotePropertyName anchorX -NotePropertyValue .5 -Force }
    if (!(Test-DiveRatio $data.anchorY)) { Add-Member -InputObject $data -NotePropertyName anchorY -NotePropertyValue 0 -Force }
    return $data
}
function Update-DiveFace($frame) {
    $state = $frame.state
    $colors = $palette[$state]
    $ink = if ($frame.dark) { $colors[1] } else { $colors[0] }
    $parts.Shell.Background = if ($frame.dark) { '#292a2e' } else { '#ffffff' }
    $parts.Shell.BorderBrush = if ($frame.dark) { '#47484d' } else { '#dee1e7' }
    $parts.Label.Foreground = if ($frame.dark) { '#f3f4f6' } else { '#21232a' }
    $parts.End.Background = if ($frame.dark) { '#e84959' } else { '#dc3546' }
    $parts.CloseGlyph.Stroke = if ($frame.dark) { '#a9b8d1' } else { '#68778f' }
    $parts.Label.Text = $frame.label
    $parts.Action.Text = $frame.action
    $parts.Action.Foreground = $ink
    $parts.Indicator.Fill = $ink
    $parts.Lamp.Fill = $ink
    $parts.OpenEyes.Stroke = $colors[2]
    $parts.Ears.Stroke = $colors[2]
    $parts.Smile.Stroke = $colors[2]
    $busy = $state -in 'connecting','thinking'
    $sleeping = $state -in 'armed','off','muted'
    $speaking = $state -eq 'speaking'
    $parts.Sleeping.Visibility = if ($sleeping) { 'Visible' } else { 'Collapsed' }
    $parts.Thinking.Visibility = if ($busy) { 'Visible' } else { 'Collapsed' }
    $parts.Eyes.Visibility = if ($sleeping -or $busy) { 'Collapsed' } else { 'Visible' }
    $parts.Smile.Visibility = if ($sleeping -or $busy -or $speaking) { 'Collapsed' } else { 'Visible' }
    $parts.Voice.Visibility = if ($speaking) { 'Visible' } else { 'Collapsed' }
    $parts.Primary.Cursor = if ($frame.enabled) { 'Hand' } else { 'SizeAll' }
    $parts.Primary.ToolTip = $frame.label + '  ' + $frame.action
    $parts.End.Visibility = if ($frame.active) { 'Visible' } else { 'Collapsed' }
    $parts.End.ToolTip = $frame.hangup
    [Windows.Automation.AutomationProperties]::SetName($parts.End,$frame.hangup)
    [Windows.Automation.AutomationProperties]::SetName($parts.Primary,$parts.Primary.ToolTip)
}

function Set-DiveAnimation($element,$property,[bool]$animate,[int]$ms,[int]$delay=0) {
    if (!$animate) { $element.BeginAnimation($property,$null); return }
    $motion = [Windows.Media.Animation.DoubleAnimation]::new()
    $motion.From = .4
    $motion.To = 1
    $motion.Duration = [Windows.Duration]::new([TimeSpan]::FromMilliseconds($ms))
    $motion.BeginTime = [TimeSpan]::FromMilliseconds($delay)
    $motion.AutoReverse = $true
    $motion.RepeatBehavior = [Windows.Media.Animation.RepeatBehavior]::Forever
    $element.BeginAnimation($property,$motion)
}
function Set-DiveMotion([string]$state,[bool]$animate) {
    $opacity = [Windows.UIElement]::OpacityProperty
    Set-DiveAnimation $parts.Lamp $opacity ($animate -and $state -in 'listening','armed','speaking') 720
    for ($i=1;$i -le 3;$i++) {
        Set-DiveAnimation $parts["Dot$i"] $opacity ($animate -and $state -in 'thinking','connecting') 310 ($i*125)
    }
    Set-DiveAnimation $parts.Voice.RenderTransform ([Windows.Media.ScaleTransform]::ScaleYProperty) ($animate -and $state -eq 'speaking') 155
}
function Get-DiveAction($frame,[string]$eventName) {
    if (!$frame) { return }
    if ($eventName -ceq 'hide') { return 'hide' }
    if ($eventName -ceq 'primary' -and $frame.enabled) { return 'primary' }
    if ($eventName -ceq 'hangup' -and $frame.active) { return 'hangup' }
}
if ($SelfTest) {
    # No Window, native handle, cursor, process ancestry or screen access.
    foreach ($state in $palette.Keys) {
        $line = '{"state":"' + $state + '","label":"\u5c0f\u667a","action":"<b>","hangup":"End","active":true,"enabled":true,"dark":false}'
        $data = Read-DiveFrame $line
        if (!$data -or $data.anchorX -ne .5 -or $data.anchorY -ne 0) { throw 'Invalid defaults' }
        Update-DiveFace $data
        Set-DiveMotion $state $true
        Set-DiveMotion $state $false
        if ($parts.Action.Text -cne '<b>' -or $parts.Label.Text.Length -ne 2 -or $parts.End.Visibility -ne 'Visible') { throw 'Invalid view' }
        if (($parts.Thinking.Visibility -eq 'Visible') -ne ($state -in 'connecting','thinking')) { throw 'Invalid busy state' }
        if (($parts.Voice.Visibility -eq 'Visible') -ne ($state -eq 'speaking')) { throw 'Invalid voice state' }
        if ((Get-DiveAction $data primary) -cne 'primary' -or (Get-DiveAction $data hangup) -cne 'hangup') { throw 'Invalid actions' }
        $data.active=$false; $data.enabled=$false; $data.dark=$true
        Update-DiveFace $data
        if ($parts.End.Visibility -ne 'Collapsed' -or (Get-DiveAction $data primary) -or (Get-DiveAction $data hangup) -or
            (Get-DiveAction $data stop) -or (Get-DiveAction $data hide) -cne 'hide') { throw 'Invalid inactive state' }
    }
    if ((Read-DiveFrame '{"state":"bad"}') -or (Read-DiveFrame 'no') -or (Read-DiveFrame $line.Replace('"active":true','"active":1'))) { throw 'Invalid input accepted' }
    $placed=Read-DiveFrame $line.Replace('}',',"anchorX":0.35,"anchorY":0.12}')
    if ($placed.anchorX -ne .35 -or $placed.anchorY -ne .12) { throw 'Anchor' }
    if (([DiveOverlay]::Fit(-900,44,.5,0,-1920,0,0,960,144) -join ',') -ne '-1080,44,360,111') { throw 'DPI' }
    if (([DiveOverlay]::Fit(901,800,.5,.5,0,0,800,600,96) -join ',') -ne '560,526,240,74') { throw 'Clamp' }
    [Console]::WriteLine('ok')
    exit 0
}

$window = [Windows.Window]::new()
$window.WindowStyle = 'None'
$window.AllowsTransparency = $true
$window.Background = 'Transparent'
$window.ShowActivated = $false
$window.Focusable = $false
$window.ShowInTaskbar = $false
$window.ResizeMode = 'NoResize'
$window.Topmost = $true
$window.Width = 240
$window.Height = 74
$window.Content = $view
$dispatcher = $window.Dispatcher
$helper = [Windows.Interop.WindowInteropHelper]::new($window)
[DiveOverlay]::Attach($helper.EnsureHandle())
$hideLabel = switch ([Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName) {
    'zh' { '"\u9690\u85cf\u673a\u5668\u4eba"' }
    'ja' { '"\u975e\u8868\u793a"' }
    'ko' { '"\uc228\uae30\uae30"' }
    'es' { '"Ocultar"' }
    'ru' { '"\u0421\u043a\u0440\u044b\u0442\u044c"' }
    default { '"Hide"' }
}
$parts.Hide.ToolTip = $hideLabel | ConvertFrom-Json
[Windows.Automation.AutomationProperties]::SetName($parts.Hide,$parts.Hide.ToolTip)
$menu = [Windows.Controls.ContextMenu]::new()
$menu.Focusable = $false
$hideItem = [Windows.Controls.MenuItem]::new()
$hideItem.Header = $parts.Hide.ToolTip
$hideItem.Focusable = $false
$null = $menu.Items.Add($hideItem)
$parts.Shell.ContextMenu = $menu
$ui = @{frame=$null; pressed=$null; hidden=$false; tick=0}
function Send-DiveAction([string]$name) {
    if ($ui.hidden -or [DiveOverlay]::Closed) { return }
    $result = Get-DiveAction $ui.frame $name
    if (!$result) { return }
    if ($result -eq 'hide') {
        $ui.hidden = $true
        $window.Hide()
    }
    [Console]::WriteLine($result)
}
$hideItem.Add_Click({ Send-DiveAction hide })
$parts.Hide.Add_Click({ Send-DiveAction hide })
$parts.End.Add_Click({ Send-DiveAction hangup })
$parts.Primary.Add_MouseLeftButtonDown({
    param($sender,$eventArgs)
    if ($ui.frame -and [DiveOverlay]::Press() -and $parts.Primary.CaptureMouse()) {
        $ui.pressed=$ui.frame.state
        $eventArgs.Handled=$true
    }
})
$parts.Primary.Add_MouseMove({
    if ($ui.pressed -and $parts.Primary.IsMouseCaptured) { $null=[DiveOverlay]::Move() }
})
$parts.Primary.Add_LostMouseCapture({ $ui.pressed=$null })
$parts.Primary.Add_MouseLeftButtonUp({
    param($sender,$eventArgs)
    if (!$ui.pressed) { return }
    $click = ![DiveOverlay]::Move() -and $ui.frame.state -ceq $ui.pressed
    $parts.Primary.ReleaseMouseCapture()
    if ($click) { Send-DiveAction primary }
    $eventArgs.Handled=$true
})
$timer = [Windows.Threading.DispatcherTimer]::new()
$timer.Interval = [TimeSpan]::FromMilliseconds(65)
$timer.Add_Tick({
    if ([DiveOverlay]::Closed) {
        $timer.Stop()
        $window.Close()
        return
    }
    if ($ui.hidden) { return }
    $line = [DiveOverlay]::Read()
    if ($line) {
        $next = Read-DiveFrame $line
        if ($next) {
            Update-DiveFace $next
            if (!$ui.frame -or $ui.frame.state -ne $next.state) {
                Set-DiveMotion $next.state ([Windows.SystemParameters]::ClientAreaAnimation)
            }
            $ui.frame = $next
            $ui.tick = 0
        }
    }
    if (!$ui.frame -or $ui.pressed) { return }
    if ($ui.tick -eq 0) {
        [DiveOverlay]::Place($ui.frame.anchorX,$ui.frame.anchorY)
        if (!$window.IsVisible) { $window.Show() }
    }
    $ui.tick = ($ui.tick+1)%5
})
$window.Add_Closed({ $dispatcher.BeginInvokeShutdown([Windows.Threading.DispatcherPriority]::Background) })
[DiveOverlay]::StartReader()
$timer.Start()
[Console]::WriteLine('ready')
[Windows.Threading.Dispatcher]::Run()
