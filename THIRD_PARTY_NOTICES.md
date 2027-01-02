# XiaozhiDive 第三方声明 · Third-party notices

[项目地址](https://github.com/geek-old-bai/dsh-xiaozhi-dive) · [自有代码的 MIT 许可证](LICENSE) · © 2026 geek-old-bai

The MIT license applies to original XiaozhiDive code. The package includes an adapted build of the Xiaozhi client. Keep both projects’ license texts and notices, `dist/LICENSE-WebRTC.txt` and the full `dist/licenses/` directory when redistributing it. Third-party libraries and optional model weights retain their respective terms.

## 构建和运行依赖

- XiaozhiDive 内嵌 [小智客户端 0.6.11](https://github.com/geek-old-bai/dsh-xiaozhi-client/tree/e1a59c26621db3abfaeff708fa2bd782cce442ee) 的设备服务、语音处理和界面。两者自有代码由 geek-old-bai 以 MIT 许可提供。构建时为内嵌版调整接口路径、语音模块归属和更新入口。独立安装的兼容客户端可直接提供服务。
- 安装包保留 `dist/licenses/client-LICENSE` 和 `dist/licenses/client-THIRD_PARTY_NOTICES.md`。可在线查阅[客户端原许可](https://github.com/geek-old-bai/dsh-xiaozhi-client/blob/e1a59c26621db3abfaeff708fa2bd782cce442ee/LICENSE)和[完整的第三方声明](https://github.com/geek-old-bai/dsh-xiaozhi-client/blob/e1a59c26621db3abfaeff708fa2bd782cce442ee/THIRD_PARTY_NOTICES.md)。声明所列文件路径以安装包根目录为准。
- 语音运行库使用 Sherpa-ONNX、ONNX Runtime、libfvad、WebRTC AEC3、pinyin-pro、path-browserify、tslib 和 bzip2 解压组件。浏览器绑定与 WebAssembly 导出适配详见 `dist/licenses/NOTICE.md`。WebRTC 及其封装的许可见 `dist/LICENSE-WebRTC.txt`、`dist/licenses/LICENSE-AEC3.txt` 和 `dist/licenses/THIRD-PARTY-AEC3.md`。运行依赖 ws、sherpa-onnx-node 和 @foxglove/wasm-bz2 由包管理器安装。
- React 和 React DOM 由 DSH 宿主提供。TypeScript、esbuild 和类型声明用于本地构建或检查。工具版本见源码中的 pnpm-lock.yaml。本项目不随源码分发 DSH、框架安装目录或模型权重。

项目名、服务名和商标用于说明兼容性及来源，相关权利归各自所有者。第三方服务仍受各自使用条件约束。
