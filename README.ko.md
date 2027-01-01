<p align="center"><img src="./icon.svg" width="76" height="76" alt="XiaozhiDive"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <b>한국어</b> · <a href="README.es.md">Español</a>
</p>

<h1 align="center">XiaozhiDive · DSH용 실시간 음성 도우미</h1>

<p align="center">
  샤오즈와 통화하면서 <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>에서 진행 중인 작업을 수정하고, 진행 상황을 확인하거나 다음 작업을 예약할 수 있습니다.
</p>

<p align="center">
  <code>@geek-old-bai/dsh-xiaozhi-dive</code> · <code>0.1.10</code> · TypeScript · <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="#install">설치</a> · <a href="#usage">첫 작업</a> · <a href="#settings">설정</a> · <a href="#privacy">개인정보</a> · <a href="#development">개발</a>
</p>

XiaozhiDive는 geek-old-bai가 독립적으로 개발한 서드 파티 플러그인으로, 샤오즈 AI의 통신 프로토콜을 지원합니다. 이 프로젝트는 샤오즈 AI 운영사 및 OpenAI와 제휴 관계가 없으며 두 곳의 공식 인증이나 추천을 받지 않았습니다.

> **어디에서 시작하나요?** 사이드바의 **샤오즈 클라이언트 → DSH 도우미**에서 대화를 선택하세요. 원하는 대화가 이미 열려 있으면 입력창 옆의 **샤오즈 통화**를 누르세요. 한 번에 한 곳에서만 통화를 시작하세요.

XiaozhiDive는 DSH 테마를 따르며 기존 [샤오즈 클라이언트](https://github.com/geek-old-bai/dsh-xiaozhi-client)에 작업 제어 기능을 추가합니다. 기기 활성화, OTA, 호출어, 오디오 처리는 클라이언트가 담당합니다. XiaozhiDive는 선택한 대화에 지시를 전달하고 DSH가 실제로 접수한 요청을 표시합니다.

<a id="install"></a>

## 설치

**XiaozhiDive 0.1.10은 Git에서 별도로 설치하는 플러그인입니다.** 같은 DSH 프로필에서 활성화한 샤오즈 클라이언트를 사용합니다. 이 버전은 GitHub에서 제공되며 아직 npm에 배포되지 않았습니다.

### DSH 데스크톱

**플러그인 → 플러그인 추가 → 타사 플러그인 설치**를 열고 아래 Git 주소를 하나씩 붙여 넣으세요.

**1. 샤오즈 클라이언트 0.6.9를 설치하고 활성화하세요.** 이미 활성화했다면 이 단계를 건너뛰세요. 연결한 기기를 다시 활성화할 필요는 없습니다.

```text
https://github.com/geek-old-bai/dsh-xiaozhi-client.git#11be46ee8f9f28c54c6dd0ed193672c25fc95e8c
```

**2. 같은 프로필에 XiaozhiDive를 설치하고 활성화하세요.**

```text
https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
```

DSH가 빌드 권한을 요청하면 신뢰할 수 있는 Git 플러그인에만 권한을 부여하세요. `blockExoticSubdeps`는 활성화된 상태로 두세요.

### DSH Web 명령줄

아래 명령 하나로 `web` 프로필에 두 플러그인을 함께 설치할 수 있습니다.

```sh
dsh plugin --profile web add "git+https://github.com/geek-old-bai/dsh-xiaozhi-client.git#11be46ee8f9f28c54c6dd0ed193672c25fc95e8c" "git+https://github.com/geek-old-bai/dsh-xiaozhi-dive.git"
```

### 소스에서 XiaozhiDive 빌드하기 (선택 사항)

먼저 사용할 프로필에서 샤오즈 클라이언트를 활성화하세요. Node.js 24, Git, pnpm을 설치한 뒤 아래 명령을 실행하세요. 이미 소스 코드가 있다면 XiaozhiDive 루트 폴더로 이동해 처음 두 줄은 건너뛰세요.

```sh
git clone https://github.com/geek-old-bai/dsh-xiaozhi-dive.git
cd dsh-xiaozhi-dive
pnpm install --frozen-lockfile
pnpm run test:release
```

`pnpm install`을 실행하면 `prepare`가 자동으로 실행됩니다. 수동으로 다시 빌드하려면 `pnpm run build`를 실행하세요. DSH 플러그인 설치 화면에 빌드한 프로젝트 루트 폴더의 절대 경로를 입력하세요. 설치 후에도 폴더를 그대로 두세요.

<a id="usage"></a>

## 첫 작업

1. 음성을 사용하려면 아직 연결하지 않은 기기를 **샤오즈 공식 → 기기 → 기기 활성화**에서 연결하세요. 글로 먼저 시험하려면 **DSH 도우미**를 여세요.
2. 기존 기본 대화를 선택하고 “빨간 사과를 그려 줘”라고 입력한 뒤 파란색 위쪽 화살표(**DSH로 보내기**)를 누르거나 Ctrl/Cmd + Enter를 누르세요. 작업 중에는 수정 요청을 바로 보내거나 **다음 차례**로 미룰 수 있습니다.
3. **DSH 연결**을 켜고 **샤오즈 통화**를 누르세요. 호출어 대기 상태라면 “你好小智”라고 말한 뒤 신호를 기다리세요. 대화 기록과 권한 요청은 **원본 대화 ↗**에서 확인합니다. 대화를 바꾸면 작성 중인 내용이 지워지고 이전 대화와의 음성 연결이 해제됩니다.

화면은 DSH의 언어 설정을 따릅니다. 아래는 기본 규칙이 인식하는 중국어 음성 명령입니다. 일부 진단 메시지도 중국어로 표시됩니다.

| 말하기 | 동작 |
| --- | --- |
| 进度如何 | 진행 상황과 최근에 확인할 수 있는 요약을 조회합니다. |
| 发给 DSH，把苹果改成绿色 | 사과를 초록색으로 바꿔 달라고 DSH에 요청합니다. |
| 做完再导出 | 현재 작업이 끝난 뒤 내보내도록 예약합니다. |
| 停一下 | 읽기를 멈추고 계속 듣습니다. |
| 取消任务 | DSH에 작업 취소를 요청합니다. |

**말 끊기**는 재생을 멈춥니다. **작업 중지**는 실행 중인 작업의 취소를 요청합니다. 자막에서 도구 이름을 펼쳐 볼 수 있습니다. 요청이 전달됐는지는 DSH의 접수 응답으로 확인하세요.

<a id="settings"></a>

## 설정

**DSH 설정 → XiaozhiDive**의 스위치 네 개는 처음에 모두 켜져 있습니다. 로컬 저장소를 공유하는 창 사이에서 설정이 동기화됩니다.

| 항목 | 껐을 때 |
| --- | --- |
| 사이드바 | 아이콘을 숨기고 열려 있는 패널과 초안, 통화는 유지합니다. **설정 → 샤오즈 클라이언트**에서 다시 열 수 있습니다. |
| 입력창 통화 버튼 | 대기 중인 버튼을 숨깁니다. 통화 중에는 종료 버튼이 남습니다. |
| 플로팅 로봇 | 로봇을 숨깁니다. 백그라운드 통화 중에는 작은 제어 버튼이 남습니다. |
| 클라이언트 작업 보고 | 자동 읽기를 멈추고 대기 중인 알림을 지웁니다. 연결된 작업의 진행 상황은 계속 물어볼 수 있습니다. 다시 켜면 다음 통화부터 적용됩니다. |

XiaozhiDive는 클라이언트의 기존 설정을 유지합니다. XiaozhiDive를 비활성화하면 대화 연결이 해제되고, 클라이언트가 계속 활성화되어 있으면 원래 화면으로 돌아갑니다.

## 데스크톱 조작 및 소요 시간

“Open Paint”처럼 명확한 명령은 의도 분류 모델 호출을 생략합니다. 별도 작업은 대기열에 추가되며 DSH가 실행과 앱 권한을 관리합니다. 브라우저의 작업 결과를 받은 후 90초 이내에 같은 통화에서 “Scroll down”이라고 말할 수 있습니다. Windows에서는 문서가 하나로 확인될 때 한 번 스크롤하고 이동 여부를 확인할 수 있습니다.

XiaozhiDive 설정에서 중앙값과 P95를 확인하거나 기록을 지울 수 있습니다. 최근 50건의 소요 시간과 결과 표시만 기기에 저장합니다. 실행 시간에는 사용자 응답 대기가 포함되고 대기열에서 기다린 시간은 제외됩니다.

<a id="privacy"></a>

## 개인정보

- 통화 음성은 선택한 샤오즈 서비스로 전송됩니다. 대화를 연결한 후 새로 인식된 음성 텍스트와 민감한 내용을 걸러 낸 요약이 해당 대화의 모델로 전송될 수 있습니다. 클라우드 모델도 포함됩니다. 전송한 메시지는 DSH가 저장합니다.
- 클라이언트의 읽기 전용 도구 `dsh_task_report`는 백그라운드 대화도 조회할 수 있습니다. 공식 서비스에서는 기본적으로 기기에서 요약을 읽어 줍니다. 자체 서버를 사용하는 경우 읽기용으로 보낸 요약이 서버에 저장될 수 있습니다.
- 앱 접근 권한은 DSH가 관리합니다. 허용한 창의 화면 캡처가 선택한 비전 모델로 전송될 수 있습니다. XiaozhiDive는 확인 결과를 텍스트로 샤오즈에 전달합니다. 창이 바뀌었거나 화면에서 수정 사항을 확인할 수 없으면 DSH에서 결과를 확인하세요.
- 클라이언트에서 새 보고를 받을 때 다시 연결하도록 설정하면 대기 시간 초과나 통신 장애로 연결이 끊긴 후에 새 보고가 도착할 때 마이크가 다시 켜질 수 있습니다. 연결이 끊긴 상태를 유지하려면 직접 통화를 종료하세요.

<a id="development"></a>

## 개발

같은 상위 폴더의 `../dsh-xiaozhi-client`에서 [샤오즈 클라이언트 0.6.9](https://github.com/geek-old-bai/dsh-xiaozhi-client)를 빌드하세요. XiaozhiDive 루트로 돌아와 다음 명령을 실행하세요.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run dev
pnpm test
```

두 플러그인 모두 설치되지 않은 별도의 테스트 프로필에서만 `.local/development`의 절대 경로를 입력해 설치하세요. 개발 버전은 같은 상위 폴더에 있는 클라이언트에 연결하고 두 플러그인을 자동으로 등록합니다. 클라이언트를 수정하면 두 프로젝트를 다시 빌드하세요. 자동 테스트는 통화, DSH 대화, 화면 캡처를 모의로 진행합니다. 실제 기기 동작은 별도로 확인하세요.

## 라이선스

MIT 라이선스는 XiaozhiDive에서 자체 작성한 코드에 적용됩니다. 타사 자료, 라이브러리, 모델에는 각각의 라이선스가 적용됩니다.

Copyright (c) 2026 geek-old-bai · [MIT](LICENSE) · [타사 고지 사항](THIRD_PARTY_NOTICES.md)

[GitHub 저장소](https://github.com/geek-old-bai/dsh-xiaozhi-dive)
