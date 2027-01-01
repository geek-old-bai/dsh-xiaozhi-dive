// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

// Narrow type declarations for the pinned browser bindings used by the worker.
declare module 'sherpa-onnx/sherpa-onnx-wasm-nodejs.js' {
  export type Runtime = {
    FS: { writeFile(name: string, data: Uint8Array): void; unlink(name: string): void }
    HEAPF32: Float32Array
    _malloc(size: number): number
    _free(ptr: number): void
    stringToUTF8(text: string, ptr: number, maxBytes: number): void
    lengthBytesUTF8(text: string): number
    setValue(ptr: number, value: number | string, type: string): void
    _SherpaOnnxCreateSpeakerEmbeddingExtractor(config: number): number
    _SherpaOnnxDestroySpeakerEmbeddingExtractor(handle: number): void
    _SherpaOnnxSpeakerEmbeddingExtractorDim(handle: number): number
    _SherpaOnnxSpeakerEmbeddingExtractorCreateStream(handle: number): number
    _SherpaOnnxSpeakerEmbeddingExtractorIsReady(handle: number, stream: number): number
    _SherpaOnnxSpeakerEmbeddingExtractorComputeEmbedding(handle: number, stream: number): number
    _SherpaOnnxSpeakerEmbeddingExtractorDestroyEmbedding(embedding: number): void
    _SherpaOnnxOnlineStreamAcceptWaveform(
      stream: number,
      sampleRate: number,
      samples: number,
      numSamples: number,
    ): void
    _SherpaOnnxOnlineStreamInputFinished(stream: number): void
    _SherpaOnnxDestroyOnlineStream(stream: number): void
  }
  export default function create(options: {
    wasmBinary: Uint8Array
    print: (s: string) => void
    printErr: (s: string) => void
  }): Promise<Runtime>
}
declare module 'sherpa-onnx/sherpa-onnx-vad.js' {
  import type { Runtime } from 'sherpa-onnx/sherpa-onnx-wasm-nodejs.js'
  export type Detector = {
    handle: number
    reset(): void
    clear(): void
    acceptWaveform(f: Float32Array): void
    isDetected(): boolean
    isEmpty(): boolean
    pop(): void
    free(): void
  }
  export function createVad(
    runtime: Runtime,
    options: {
      sileroVad: {
        model: string
        threshold: number
        minSilenceDuration: number
        minSpeechDuration: number
        windowSize: number
        maxSpeechDuration: number
      }
      sampleRate: number
      bufferSizeInSeconds: number
      provider: 'cpu'
      numThreads: 1
      debug: 0
    },
  ): Detector
}
declare module 'sherpa-onnx/sherpa-onnx-kws.js' {
  import type { Runtime } from 'sherpa-onnx/sherpa-onnx-wasm-nodejs.js'
  export type KeywordStream = {
    handle: number
    acceptWaveform(rate: number, f: Float32Array): void
    free(): void
  }
  export type Spotter = {
    handle: number
    createStream(): KeywordStream
    isReady(s: KeywordStream): boolean
    decode(s: KeywordStream): void
    getResult(s: KeywordStream): { keyword?: string }
    reset(s: KeywordStream): void
    free(): void
  }
  export function createKws(
    runtime: Runtime,
    options: {
      featConfig: { samplingRate: number; featureDim: number }
      modelConfig: {
        transducer: { encoder: string; decoder: string; joiner: string }
        tokens: string
        provider: 'cpu'
        numThreads: 1
        debug: 0
      }
      keywords: string
      keywordsScore: number
      keywordsThreshold: number
      maxActivePaths: number
      numTrailingBlanks: number
    },
  ): Spotter
}
declare module 'sherpa-onnx/sherpa-onnx-asr.js' {
  import type { Runtime } from 'sherpa-onnx/sherpa-onnx-wasm-nodejs.js'
  export type OnlineStream = {
    handle: number
    acceptWaveform(sampleRate: number, samples: Float32Array): void
    inputFinished(): void
    free(): void
  }
  export type OnlineRecognizer = {
    handle: number
    createStream(): OnlineStream
    isReady(stream: OnlineStream): boolean
    decode(stream: OnlineStream): void
    isEndpoint(stream: OnlineStream): boolean
    reset(stream: OnlineStream): void
    getResult(stream: OnlineStream): { text?: string } & Record<string, unknown>
    free(): void
  }
  export function createOnlineRecognizer(
    runtime: Runtime,
    config: {
      featConfig: { sampleRate: number; featureDim: number }
      modelConfig: {
        transducer: { encoder: string; decoder: string; joiner: string }
        tokens: string
        numThreads: number
        provider: 'cpu'
        debug: number
      }
      decodingMethod: 'greedy_search'
      maxActivePaths: number
      enableEndpoint: 0 | 1
      rule1MinTrailingSilence: number
      rule2MinTrailingSilence: number
      rule3MinUtteranceLength: number
    },
  ): OnlineRecognizer
}
