# Password reset API

Apply `migrations/20261026_password_reset_tokens.sql` and `migrations/20261103_normalize_user_emails.sql` to the Supabase database before enabling these endpoints. The email migration stops with an error if case-insensitive duplicates exist; resolve those addresses before rerunning it.

Configure `SMTP_USER` and `SMTP_PASS` for email delivery. The sender address is `SMTP_FROM` if set, otherwise `NEXLOG Logistics <SMTP_USER>`, otherwise the default system mailbox. `FRONTEND_URL` defaults to `http://localhost:3000` and is also the only browser origin allowed by the backend CORS policy; set it to the deployed frontend origin in production. The reset page is `/reset-password` (FE `app/reset-password`). Set `PASSWORD_RESET_URL` to override the full reset page URL.

Gemini-backed API routes require `GEMINI_API_KEY` (or `GOOGLE_GEMINI_API_KEY`). `GEMINI_MODEL` optionally selects the model and defaults to `gemini-2.5-flash`. These routes require an authenticated user.

## Endpoints

- `POST /api/auth/forgot-password` with `{ "email": "user@example.com" }` requests a reset link. The response is always `200 OK` with the same message, whether or not the email is registered and whether or not the email could be sent.
- `POST /api/auth/reset-password` with `{ "token": "...", "newPassword": "..." }` resets the password. Reset tokens are single-use.
- `PATCH /api/auth/change-password` requires authentication and `{ "currentPassword": "...", "newPassword": "..." }`.

Passwords must contain at least 8 characters and no more than 72 UTF-8 bytes. Reset links expire after 30 minutes by default; `system_settings.password_reset_expiry_minutes` (or the older `password_reset_link_lifetime`) overrides the lifetime in minutes.

## When email cannot be sent

There is no fallback mail service (no Ethereal): nothing is sent outside the configured SMTP.

- SMTP not configured, or SMTP verification fails: a warning `[EmailService] SMTP verification failed (...)` is logged when credentials exist but fail, the email is skipped, and the server logs `[forgotPassword:<requestId>] Reset email dispatch failed`. The API response does not change.
- **Development only** (`NODE_ENV=development`, e.g. `npm run dev`): the server console also prints `[EmailService] (dev) Chưa cấu hình SMTP — link đặt lại mật khẩu cho <email>: <resetUrl>`. This line is never printed in production or test, because the link contains a live reset token.

## Testing locally without SMTP

1. Run the backend with `npm run dev` and leave `SMTP_USER` / `SMTP_PASS` empty.
2. Send `POST http://localhost:9999/api/auth/forgot-password` with **Body → raw → JSON** `{ "email": "<email of an existing ACTIVE user>" }`. Expect `200 OK` and the generic message.
3. Copy the reset link from the server console line above (no line is printed for an unknown or locked email). Open it in the browser, or send `POST http://localhost:9999/api/auth/reset-password` with `{ "token": "<token from the link>", "newPassword": "newpass123" }`.
4. Expect `200 OK` and `"Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại."`. Log in with the new password. The token can only be used once.

To test real email delivery, configure SMTP; the reset link is delivered to the account email and the API returns the same generic message.
