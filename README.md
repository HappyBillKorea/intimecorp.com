# intimecorp.com — 인타임 홈페이지

회사 소개(사업 3개: 위드타임, 여강해 TV, 바이브 코딩 클래스)와 협업 문의 양식이 있는 한 페이지 홈페이지입니다.

## 구성
- `public/index.html` 첫 화면 (문구 수정은 여기서)
- `public/privacy.html` 문의 양식용 개인정보 처리방침
- `public/style.css` 디자인
- `server.js` 화면을 보여 주고, 문의(`/api/contact`)를 support@intimecorp.com 메일로 전달하는 서버 (외부 패키지 없음)
- 문의 내용은 서버에 저장하지 않습니다.

## 실행·확인
```
npm start   # http://localhost:3000
npm test
```

## Railway 배포 때 넣을 값 (Variables)
- 설정 없이도 문의가 support@intimecorp.com으로 메일로 갑니다(FormSubmit, 가입 없음). 처음 한 번만 그 메일함에 온 FormSubmit 확인 메일에서 "Activate Form"을 눌러야 합니다.
- `CONTACT_MAIL_TO` (선택): 받는 주소를 바꿀 때
- `RESEND_API_KEY`, `MAIL_FROM` (선택): FormSubmit 대신 Resend로 보낼 때(도메인 인증 필요)
- `SITE_URL` (선택): 기본 https://intimecorp.com

## 남은 일
- 통신판매업 신고번호: 제2026-서울송파-3351호 (바닥글에 표시)
