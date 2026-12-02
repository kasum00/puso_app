# DESIGN_SYSTEM

Token lấy nguyên từ cấu hình Tailwind của Stitch (`tailwind.config.js`): màu (`primary-deep-teal`, `soft-mint`, `*-surface` theo trạng thái ổn định/chú ý/khẩn cấp/thiếu dữ liệu), bo góc, khoảng cách (`page-margin`, `section`), cỡ chữ (`title-*`, `label-*`, `body-*`, `metric-*`). Phông Be Vietnam Pro; biểu tượng Material Symbols Outlined (gói `material-symbols`).

Thành phần: Button/LinkButton/IconButton, StatusPill (màu + biểu tượng + chữ, không chỉ màu), Card/Section, Input/Select/Switch/Checkbox/SegmentedControl, BottomSheet/ConfirmDialog, trạng thái (Loading/Skeleton/Empty/Error/Offline/Notice), VitalMetricCard, AIInsightCard, AlertCard, FamilyMemberRow, ConsentControl, TrendChart/Sparkline (SVG).

Trợ năng: vùng chạm ≥48px, focus ring rõ, `data-large-text` / `data-high-contrast` / `data-reduced-motion` trên `<html>`, biểu đồ có `role="img"` và mô tả.
