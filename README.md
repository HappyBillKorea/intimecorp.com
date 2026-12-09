# intimecorp.com — 인타임 홈페이지

회사 소개(사업 3개: 위드타임, 여강해 TV, 바이브 코딩 클래스)와 협업 문의 양식이 있는 한 페이지 홈페이지입니다.

## 구성
- `public/index.html` 첫 화면 (문구 수정은 여기서)
- `public/privacy.html` 문의 양식용 개인정보 처리방침
- `public/style.css` 디자인
- `server.js` 화면을 보여 주고, 문의(`/api/contact`)를 텔레그램으로 전달하는 서버 (외부 패키지 없음)
- 문의 내용은 서버에 저장하지 않습니다.

## 실행·확인
```
npm start   # http://localhost:3000
npm test
```

## Railway 배포 때 넣을 값 (Variables)
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`: 문의 알림을 받을 텔레그램.
- `RESEND_API_KEY`: 문의 알림 메일을 보낼 Resend 키. 메일은 `support@intimecorp.com`으로 갑니다(바꾸려면 `CONTACT_MAIL_TO`). 보내는 주소는 기본 `noreply@intimecorp.com`이라 Resend에서 intimecorp.com 도메인 인증이 필요합니다(바꾸려면 `MAIL_FROM`).
- 텔레그램과 메일 설정이 둘 다 없으면 문의 양식이 "지금은 받을 수 없어요"로 안내합니다. 둘 중 하나라도 전달되면 접수 성공입니다.
- `SITE_URL` (선택): 기본 https://intimecorp.com

## 남은 일
- 통신판매업 신고번호: 제2026-서울송파-3351호 (바닥글에 표시)
