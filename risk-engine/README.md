# risk-engine (dev/staging skeleton)

Khung FastAPI theo `docs/backend/risk-engine.openapi.yaml`. **Không có model, không có ngưỡng, không có điểm**: luôn trả `withheld_low_confidence` với
`validation_status: development`; backend không bao giờ chấp nhận đây là kết quả đã duyệt. Từ chối khởi động khi `APP_ENV=production`. Không ghi log thân yêu cầu.
Đã smoke-test bằng `fastapi.testclient` (healthz 200, thiếu token 401, trả `withheld_low_confidence`, trường thừa 422); image Docker chưa được build — xem `docs/backend/PHASE_28_REPORT.md`.

    RISK_ENGINE_TOKEN=<>=16 ký tự> uvicorn app.main:app --port 8000
