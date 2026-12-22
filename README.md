# intimecorp.com — 인타임 홈페이지

회사 소개(사업 4개: 위드타임, 여강해 TV, 바이브 코딩 클래스, 홈페이지 제작/유지보수)와 협업 문의 양식이 있는 한 페이지 홈페이지입니다.

## 구성
- `public/index.html` 첫 화면 (문구 수정은 여기서)
- `public/privacy.html` 문의 양식용 개인정보 처리방침
- `public/style.css` 디자인
- `server.js` 화면을 보여 주고, 문의(`/api/contact`)를 support@intimecorp.com 메일로 전달하는 서버 (외부 패키지 없음)

## 실행·확인
```
npm start   # http://localhost:3000
npm test
```

## Railway 배포 때 넣을 값 (Variables)
- 설정 없이도 문의가 support@intimecorp.com으로 메일로 갑니다(FormSubmit, 가입 없음). 처음 한 번만 그 메일함에 온 FormSubmit 확인 메일에서 "Activate Form"을 눌러야 합니다.
- 문의는 먼저 서버 저장 공간(Railway 볼륨 `/data/inquiries.jsonl`)에 저장되고, 1년이 지나면 자동으로 지워집니다. 메일이 실패해도 문의는 사라지지 않습니다.
- 방문자 통계: 화면이 열릴 때 브라우저가 `/api/visit`로 알리면 하루 단위 숫자(방문자·화면 수·유입 경로)를 `/data/visits.json`에 쌓습니다. IP는 저장하지 않습니다. https://intimecorp.com/admin/stats 에서 봅니다(문의 보관함과 같은 비밀번호).
- `ADMIN_PASSWORD`: 문의 보관함 https://intimecorp.com/admin 비밀번호 (아이디는 아무거나). 없으면 보관함이 열리지 않습니다.
- `CONTACT_MAIL_TO` (선택): 받는 주소를 바꿀 때
- `RESEND_API_KEY`, `MAIL_FROM` (선택): FormSubmit 대신 Resend로 보낼 때(도메인 인증 필요)
- `SITE_URL` (선택): 기본 https://intimecorp.com
- `public/mail/signature-logo.png`: 대표 메일 서명에 쓰는 로고 그림입니다. 이미 보낸 메일도 이 주소에서 그림을 불러오니 지우거나 주소를 바꾸지 않습니다.

## 남은 일
- 통신판매업 신고번호: 제2026-서울송파-3351호 (바닥글에 표시)
