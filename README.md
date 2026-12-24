# hanguel-fix

한/영 키를 안 바꾸고 친 Claude Code 슬래시 명령어를 영어 명령어로 찾아 주는 플러그인입니다.
AI에게 묻지 않고 두벌식 자판의 키 위치만 되돌리므로, 변환에는 토큰을 쓰지 않습니다.

| 입력 | 찾는 명령어 |
| --- | --- |
| `/ㅕㄴㅁㅎㄷ` | `/usage` |
| `/칟ㅁㄱ` | `/clear` |
| `/챙ㄷ-ㄱㄷ퍋ㅈ` | `/code-review` |

## 설치

터미널에서 연 Claude Code의 입력창에:

```
/plugin install hanguel-fix --marketplace starwarzuwan/hanguel-fix
```

또는 셸에서:

```
claude plugin install hanguel-fix --marketplace starwarzuwan/hanguel-fix
```

데스크톱 앱에서는 입력창 옆 **+** → **Plugins** → **Add marketplace**에 `starwarzuwan/hanguel-fix`를 넣은 뒤 **Add plugin**을 누릅니다.

## 사용법

메시지 **맨 앞**에 `/`로 시작하는 한글을 치면 추천이 뜹니다. 문장 중간의 `/`는 건드리지 않습니다.

- **Enter**: 맨 위 추천을 바로 실행합니다. 단, 오타로 짐작한 명령어와 덜 친 `/clear`는 입력창에 채우기만 합니다.
- **데스크톱 앱**: 추천이 입력창 위에 뜹니다. `/ㅕㄴ2`처럼 번호를 붙이거나 버튼을 눌러 고릅니다. 앱이 ↑↓ 키를 플러그인에 넘기지 않아 방향키로는 고를 수 없습니다.
- **터미널**: 추천이 원래 자동완성 목록에 함께 뜹니다.

맞는 명령어가 없으면 입력한 글을 그대로 보냅니다.

## 알아 둘 점

- 두벌식 자판만 지원합니다.
- `/ㅕㄴㅁㅎㄷ 이거 왜 이래?`처럼 정확한 명령어로 시작하면 뒤의 말은 명령어의 인자로 들어갑니다.
- 데스크톱 앱에서는 맨 앞에 `/`가 있는 동안에만 입력창의 글을 읽습니다. 읽은 글은 명령어를 찾는 데만 쓰고, 저장하거나 외부로 보내지 않습니다.

## 개발

```
claude plugin validate .
claude plugin test .
```

## 라이선스

[MIT](LICENSE)
