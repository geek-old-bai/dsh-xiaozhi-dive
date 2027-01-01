# XiaozhiDive 第三方声明 · Third-party notices

[项目地址](https://github.com/geek-old-bai/dsh-xiaozhi-dive) · [自有代码的 MIT 许可证](LICENSE) · © 2026 geek-old-bai

The MIT license applies to original XiaozhiDive code. Retain LICENSE and this notice with redistributed copies. The separately installed Xiaozhi client and any optional models retain their own notices and terms.

## 构建和运行依赖

- [小智客户端 0.6.9](https://github.com/geek-old-bai/dsh-xiaozhi-client/tree/11be46ee8f9f28c54c6dd0ed193672c25fc95e8c) 的部分模块由 XiaozhiDive 编译使用。两者自有代码署名及 MIT 条款一致，见本包 [LICENSE](LICENSE) 和 [客户端原许可](https://github.com/geek-old-bai/dsh-xiaozhi-client/blob/11be46ee8f9f28c54c6dd0ed193672c25fc95e8c/LICENSE)。客户端作为独立依赖提供音频及设备服务。若同时分发客户端，请保留客户端的 `LICENSE`、[第三方声明](https://github.com/geek-old-bai/dsh-xiaozhi-client/blob/11be46ee8f9f28c54c6dd0ed193672c25fc95e8c/THIRD_PARTY_NOTICES.md)、`dist/LICENSE-WebRTC.txt` 和完整的 `dist/licenses/` 目录。
- React 和 React DOM 由 DSH 宿主提供。TypeScript、esbuild 和类型声明用于本地构建或检查。工具版本见源码中的 tools/package-lock.json。本项目不随源码分发 DSH、框架安装目录或模型权重。

项目名、服务名和商标用于说明兼容性及来源，相关权利归各自所有者。第三方服务仍受各自使用条件约束。
