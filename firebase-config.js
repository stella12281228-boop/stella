/* ─────────────────────────────────────────────────────────────
   합동 비서실 · Firebase 설정 파일
   ─────────────────────────────────────────────────────────────
   아래 CONFIG 를 채우면 페이지가 자동으로 실시간(여러 기기 공유) 모드로 켜집니다.
   비워 두면 "로컬 모드"(같은 브라우저의 여러 탭끼리만 실시간 공유)로 동작합니다.
   페이지 안 ⚙️ 설정 창에서도 같은 값을 붙여넣어 연결할 수 있습니다.

   예시:
   window.PICKLE_FIREBASE_CONFIG = {
     apiKey: "AIza...",
     authDomain: "pickle-office-xxxx.firebaseapp.com",
     databaseURL: "https://pickle-office-xxxx-default-rtdb.firebaseio.com",
     projectId: "pickle-office-xxxx",
     appId: "1:1234:web:abcd"
   };
   ───────────────────────────────────────────────────────────── */
window.PICKLE_FIREBASE_CONFIG = null;
