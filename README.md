# 🥒 합동 비서실 (Pickle Office)

여러 피클이 함께 쓰는 실시간 비서실 웹페이지입니다.
오피스 맵 · 회의실 · 작업실 세 공간이 한 페이지에 있고, 바뀐 내용이 실시간으로 함께 보입니다.

- 주소: <https://stella12281228-boop.github.io/stella/>
- 설치 없이 브라우저에서 바로 열립니다 (모바일·PC 반응형).

## 쓰는 법

1. 링크를 열고 **이름 / 이니셜(1글자) / 색상**을 정하면 평면도에 내 피클 캐릭터가 생깁니다.
2. **오피스 맵** — 내 캐릭터를 누르면 상태(💻 근무 중 · 📋 회의 중 · ☕ 휴식 · 🚶 외출 · 🌙 퇴근), 한줄 상태메시지, 있는 방(회의실·작업실·오피스·라운지·현관)을 바꿀 수 있습니다. 다른 피클의 캐릭터를 누르면 그 사람의 현재 상태를 볼 수 있습니다.
3. **회의실** — 안건 등록, 의견 남기기, 결정사항 체크리스트.
4. **작업실** — 할 일 / 진행 중 / 완료 칸반(끌어서 옮기기 또는 ◀ ▶ 버튼), 담당 피클 지정, 공유 링크·메모 보드를 씁니다.

## 실시간 공유 (Firebase Realtime Database)

기본 상태는 **로컬 모드**입니다. 이 모드에서는 같은 브라우저의 여러 탭끼리만 내용이 공유됩니다.

여러 기기·여러 피클이 실제로 같은 데이터를 보려면 무료 Firebase Realtime Database를 연결하세요.

1. <https://console.firebase.google.com> 에서 프로젝트를 하나 만듭니다(Spark 무료 플랜으로 충분).
2. **빌드 → Realtime Database → 데이터베이스 만들기** 를 누르고, 위치를 고른 뒤 **테스트 모드**로 시작합니다.
3. **프로젝트 설정(⚙️) → 일반 → 내 앱 → 웹 앱 추가** 에서 설정값을 복사합니다.
4. 이 저장소의 `firebase-config.js` 에서 `window.PICKLE_FIREBASE_CONFIG = null;` 부분을 아래처럼 채우고 커밋합니다.

```js
window.PICKLE_FIREBASE_CONFIG = {
  apiKey: "…",
  authDomain: "…firebaseapp.com",
  databaseURL: "https://…-default-rtdb.firebaseio.com",
  projectId: "…",
  appId: "…"
};
```

페이지 안 **⚙️ 설정** 창에서 같은 JSON을 붙여넣어도 그 브라우저에만 적용됩니다(저장소에 반영하려면 위 파일).

### 규칙(Realtime Database → 규칙)

링크를 아는 피클이 모두 함께 쓰는 구조라 읽기/쓰기를 열어 둡니다.

```json
{
  "rules": {
    "office": {
      ".read": true,
      ".write": true
    }
  }
}
```

> 링크를 아는 사람은 누구나 읽고 쓸 수 있습니다. 민감한 개인정보(주민번호·계좌·비밀번호 등)는 올리지 마세요.
> 더 조이려면 Firebase **Authentication(익명 로그인)** 을 켜고 `.read`/`.write` 를 `"auth != null"` 로 바꾸면 됩니다.

## 예시 데이터

⚙️ 설정 → **예시 데이터 채우기** 를 누르면 예시 피클 3명(루나·디노·코코)과 예시 안건·할 일이 채워져 화면을 바로 익힐 수 있습니다. **예시 데이터 지우기** 로 정리할 수 있습니다.

## 파일

| 파일 | 설명 |
| --- | --- |
| `index.html` | 화면 구조 |
| `styles.css` | 디자인 (모바일·PC 반응형) |
| `app.js` | 실시간 동기화 / 오피스 맵 · 회의실 · 작업실 동작 |
| `firebase-config.js` | 실시간 DB 연결 설정 (비워 두면 로컬 모드) |

## 데이터 구조

```
office/
  members/{id}    이름·이니셜·색·상태·방·한줄메시지·접속시각
  agenda/{id}     회의실 안건
  chat/{id}       회의실 의견
  decisions/{id}  결정사항 체크리스트
  tasks/{id}      작업실 칸반 (todo / doing / done, 담당)
  notes/{id}      공유 링크·메모
```
