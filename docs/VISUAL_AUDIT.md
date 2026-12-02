# VISUAL AUDIT — PUSO v2 (Phase 12)

Ngày: 03/12/2026 • Bản build: `dist` từ mã nguồn cuối (sau các sửa trong Phase 12) • Công cụ: `scripts/visual-audit.mjs` (Playwright + Chrome hệ thống).

## Phương pháp
1. **Chụp tự động**: 75 màn hình ở 390×844 (viewport + toàn trang) và 7 kích thước khác (320×568, 360×800, 375×812, 412×915, 430×932, 768×1024, 1440×900) + cỡ chữ "Rất lớn" ở 320 và 390. Tổng 825 tác vụ, 0 lỗi, 0 lỗi console. Ảnh tham chiếu Stitch chụp từ `code.html` cùng kích thước 390×844.
2. **Đo bố cục tự động** trên mỗi trang: tràn ngang (`h-overflow`), phần tử vượt mép phải (`off-viewport`), chữ bị cắt (`clipped-text`), phần tử tương tác cuối bị thanh điều hướng che (`under-nav`). Kết quả thô: `docs/visual/report.json`, nhật ký `docs/visual/progress.jsonl`.
3. **So sánh bằng mắt**: cả 75 cặp ảnh app/Stitch (390×844) được xem cạnh nhau. Tiêu chí: bố cục, kiểu chữ, màu, khoảng cách, tính nhất quán thành phần.
4. **Kiểm tra lại**: màn bị sửa (05, 08, 08a, 22) được chụp/đo lại ở cả 10 cấu hình; kết quả ghi đè vào `report.json` (trường `rechecked`).

## Giới hạn của kiểm tra
- So sánh Stitch là đánh giá bằng mắt, **không** phải diff pixel; dữ liệu demo khác ảnh minh họa Stitch nên con số/nhãn khác là bình thường.
- Bộ đo bố cục là heuristic: hàng chip/ngày cuộn ngang (`overflow-x-auto`) bị tính là `off-viewport`, nhãn `sr-only` bị tính là `clipped-text` — đều là dương tính giả đã xác minh trong mã.
- Chỉ kiểm tra Chrome desktop giả lập kích thước; chưa thử trên thiết bị thật, Safari/iOS, hay trình đọc màn hình thật.
- Ảnh toàn trang (75 ảnh) nằm ngoài repo do dung lượng; ảnh trong repo là viewport 390×844 + 12 ảnh cỡ chữ Rất lớn (`<id>-xl320.jpg`, `<id>-xl390.jpg` cho 04, 05, 06, 12, 13, 71).

## Kết quả tổng hợp
- 75/75 màn hình render, không có màn "đang xây dựng", không lỗi console.
- Lỗi thật tìm thấy và đã sửa: **4** (05 tràn ngang ở 320; 08 nút Gửi lệch ở Rất lớn/320; 08a thanh nhập bị che bởi điều hướng; 22 màu cảnh báo chưa đọc).
- Phát hiện còn lại sau sửa: 8 màn, tất cả là dương tính giả đã xác minh (cuộn ngang chủ đích / nhãn sr-only).
- Không thiết kế lại màn nào trong Phase 12. Các khác biệt "Chủ đích" là quyết định đã ghi ở Phase 11 (DECISIONS.md).

Cột "Responsive" = số cấu hình (trên 10) không có phát hiện bố cục.

| ID | Màn hình | Route | Stitch | Ảnh | So với Stitch (bố cục/chữ/màu/khoảng cách/thành phần) | Responsive | Phát hiện tự động | Ghi chú | Trạng thái sửa |
|---|---|---|---|---|---|---|---|---|---|
| 10 | Chi tiết cảnh báo | `/alerts/:alertId` | `10._chi_ti_t_c_nh_b_o_alert_detail` | [app](visual/app/10.jpg) · [stitch](visual/stitch/10.jpg) | Khớp | 10/10 | — | Số đo từ dữ liệu (142/88), thêm nút Đọc to khi bật. | — |
| 11 | Gia đình | `/family` | `11._gia_nh_family_dashboard` | [app](visual/app/11.jpg) · [stitch](visual/stitch/11.jpg) | Khớp | 10/10 | — | — | — |
| 12 | Sức khỏe người thân | `/family/:memberId` | `12._s_c_kh_e_ng_i_th_n_family_detail` | [app](visual/app/12.jpg) · [stitch](visual/stitch/12.jpg) | Khớp | 10/10 | — | — | — |
| 13 | Khẩn cấp SOS | `/emergency` | `13._kh_n_c_p_sos_emergency_sos` | [app](visual/app/13.jpg) · [stitch](visual/stitch/13.jpg) | Khớp | 10/10 | — | Thêm banner "Bản mô phỏng" (an toàn lâm sàng). | Chủ đích |
| 14 | Chăm sóc | `/care` | `14._ch_m_s_c_care_services` | [app](visual/app/14.jpg) · [stitch](visual/stitch/14.jpg) | Khớp | 10/10 | — | — | — |
| 15 | Tìm bệnh viện | `/care/hospitals` | `15._t_m_b_nh_vi_n_hospital_discovery` | [app](visual/app/15.jpg) · [stitch](visual/stitch/15.jpg) | Khớp | 0/10 | clipped-text, off-viewport | Hàng chip lọc cuộn ngang (off-viewport là chủ đích). clipped-text là nhãn sr-only. | Không cần sửa |
| 16 | Kế hoạch sức khỏe cá nhân | `/plan` | `16._k_ho_ch_s_c_kh_e_health_plan` | [app](visual/app/16.jpg) · [stitch](visual/stitch/16.jpg) | Khớp | 10/10 | — | — | — |
| 17 | Chương trình phòng ngừa đột quỵ | `/prevention` | `17._ph_ng_ng_a_t_qu_prevention_program` | [app](visual/app/17.jpg) · [stitch](visual/stitch/17.jpg) | Khớp | 10/10 | — | — | — |
| 18 | Hồ sơ y tế hợp nhất | `/records` | `18._h_s_s_c_kh_e_unified_records` | [app](visual/app/18.jpg) · [stitch](visual/stitch/18.jpg) | Khớp | 0/10 | clipped-text, off-viewport | Chip lọc cuộn ngang. clipped-text là nhãn sr-only. | Không cần sửa |
| 19 | Quản lý thiết bị | `/devices` | `19._qu_n_l_thi_t_b_device_management` | [app](visual/app/19.jpg) · [stitch](visual/stitch/19.jpg) | Khớp | 10/10 | — | — | — |
| 20 | Cá nhân | `/profile` | `20._c_nh_n_profile` | [app](visual/app/20.jpg) · [stitch](visual/stitch/20.jpg) | Khớp | 10/10 | — | — | — |
| 21 | Quyền riêng tư & đồng thuận | `/settings/privacy` | `21._quy_n_ri_ng_t_ng_thu_n_privacy_center` | [app](visual/app/21.jpg) · [stitch](visual/stitch/21.jpg) | Khớp | 10/10 | — | — | — |
| 22 | Trung tâm thông báo | `/notifications` | `22._trung_t_m_th_ng_b_o_notification_center` | [app](visual/app/22.jpg) · [stitch](visual/stitch/22.jpg) | Khớp sau sửa | 2/10 | off-viewport | Cảnh báo chưa đọc dùng nền mint thay vì nền "cần chú ý" như Stitch. | Đã sửa: bg-attention-surface cho cảnh báo chưa đọc |
| 23 | Cài đặt trợ năng | `/settings/accessibility` | `23._c_i_t_tr_n_ng_accessibility_settings` | [app](visual/app/23.jpg) · [stitch](visual/stitch/23.jpg) | Thiết kế lại có chủ đích | 10/10 | — | 3 cỡ chữ thật + công tắc đơn giản/tương phản/giảm chuyển động/đọc to (Phase 11). | Chủ đích |
| 24 | Quản lý gói dịch vụ | `/settings/subscription` | `24._qu_n_l_g_i_d_ch_v_subscription` | [app](visual/app/24.jpg) · [stitch](visual/stitch/24.jpg) | Khớp | 10/10 | — | — | — |
| 25 | Trợ giúp & hỗ trợ | `/help` | `25._tr_gi_p_h_tr_help_support` | [app](visual/app/25.jpg) · [stitch](visual/stitch/25.jpg) | Khớp | 0/10 | clipped-text | clipped-text là nhãn sr-only (dương tính giả). | Không cần sửa |
| 66 | Trung tâm quản lý thuốc | `/medications` | `66._trung_t_m_qu_n_l_thu_c_medication_center` | [app](visual/app/66.jpg) · [stitch](visual/stitch/66.jpg) | Khác theo dữ liệu | 10/10 | — | Phiên kiểm tra chọn "Của tôi" (chưa có thuốc) — Stitch minh họa Bố. | — |
| 67 | Thêm thuốc và lịch uống | `/medications/new` | `67._th_m_thu_c_l_ch_u_ng_add_medication` | [app](visual/app/67.jpg) · [stitch](visual/stitch/67.jpg) | Khớp | 10/10 | — | — | — |
| 68 | Lịch sử uống thuốc | `/medications/history` | `68._l_ch_s_u_ng_thu_c_adherence_history` | [app](visual/app/68.jpg) · [stitch](visual/stitch/68.jpg) | Khớp | 10/10 | — | — | — |
| 69 | Cơ sở y tế đã kết nối | `/care/providers` | `69._c_s_y_t_k_t_n_i_connected_providers` | [app](visual/app/69.jpg) · [stitch](visual/stitch/69.jpg) | Khác theo dữ liệu | 10/10 | — | "Của tôi" chưa đủ dữ liệu tuân thủ. | — |
| 70 | Yêu cầu chia sẻ dữ liệu y tế | `/care/providers/:providerId/data-request` | `70._y_u_c_u_chia_s_d_li_u_data_access_request` | [app](visual/app/70.jpg) · [stitch](visual/stitch/70.jpg) | Khớp | 10/10 | — | Phạm vi dữ liệu là checkbox tương tác thay vì dấu tích tĩnh. | Chủ đích |
| 71 | Nhập chỉ số thủ công | `/health/manual` | `71._nh_p_ch_s_th_c_ng_manual_entry` | [app](visual/app/71.jpg) · [stitch](visual/stitch/71.jpg) | Mở rộng có chủ đích | 10/10 | — | Form 7 chỉ số, sửa/xóa, lịch sử (Phase 11). | Chủ đích |
| 72 | Báo cáo sức khỏe cá nhân | `/reports/personal` | `72._b_o_c_o_s_c_kh_e_c_nh_n_personal_report` | [app](visual/app/72.jpg) · [stitch](visual/stitch/72.jpg) | Khớp | 10/10 | — | Nội dung báo cáo động theo quyền. | — |
| 73 | Báo cáo sức khỏe gia đình | `/reports/family` | `73._b_o_c_o_s_c_kh_e_gia_nh_family_report` | [app](visual/app/73.jpg) · [stitch](visual/stitch/73.jpg) | Mở rộng có chủ đích | 10/10 | — | Mục báo cáo động, liệt kê phần bị loại trừ do quyền. | Chủ đích |
| 74 | Tóm tắt sự kiện cấp cứu | `/emergency/summary` | `74._t_m_t_t_s_ki_n_c_p_c_u_event_summary` | [app](visual/app/74.jpg) · [stitch](visual/stitch/74.jpg) | Khác theo dữ liệu | 10/10 | — | Không có sự kiện SOS trong phiên → chỉ 1 dòng diễn biến. | — |
| 75 | Theo dõi sau khám | `/appointments/:appointmentId/follow-up` | `75._theo_d_i_sau_kh_m_post_appointment_follow_up` | [app](visual/app/75.jpg) · [stitch](visual/stitch/75.jpg) | Khớp | 10/10 | — | — | — |
| 01 | Chào mừng | `/welcome` | `01._ch_o_m_ng_welcome_screen` | [app](visual/app/01.jpg) · [stitch](visual/stitch/01.jpg) | Khớp | 10/10 | — | — | — |
| 02 | Đăng nhập | `/login` | `02._ng_nh_p_login` | [app](visual/app/02.jpg) · [stitch](visual/stitch/02.jpg) | Khớp | 10/10 | — | — | — |
| 02a | Đăng ký tài khoản | `/register` | `02a._ng_k_registration` | [app](visual/app/02a.jpg) · [stitch](visual/stitch/02a.jpg) | Khớp | 10/10 | — | — | — |
| 02b | Xác thực OTP | `/register/otp` | `02b._x_c_th_c_otp_otp_verification` | [app](visual/app/02b.jpg) · [stitch](visual/stitch/02b.jpg) | Khớp | 10/10 | — | — | — |
| 02c | Chọn vai trò sử dụng | `/onboarding/role` | `02c._ch_n_vai_tr_user_role_selection` | [app](visual/app/02c.jpg) · [stitch](visual/stitch/02c.jpg) | Khớp | 10/10 | — | — | — |
| 02d | Hồ sơ sức khỏe cá nhân | `/onboarding/profile` | `02d._h_s_s_c_kh_e_c_nh_n_health_profile` | [app](visual/app/02d.jpg) · [stitch](visual/stitch/02d.jpg) | Khớp | 10/10 | — | — | — |
| 02e | Tiền sử bệnh lý | `/onboarding/history` | `02e._ti_n_s_b_nh_l_medical_history` | [app](visual/app/02e.jpg) · [stitch](visual/stitch/02e.jpg) | Khớp | 10/10 | — | — | — |
| 02f | Đồng thuận dữ liệu sức khỏe | `/onboarding/consent` | `02f._ng_thu_n_d_li_u_initial_data_consent` | [app](visual/app/02f.jpg) · [stitch](visual/stitch/02f.jpg) | Khớp | 10/10 | — | — | — |
| 03 | Kết nối PUSO Watch | `/onboarding/watch` | `03._k_t_n_i_puso_watch_connect_watch` | [app](visual/app/03.jpg) · [stitch](visual/stitch/03.jpg) | Khớp | 10/10 | — | — | — |
| 03a | Quét Bluetooth | `/devices/scan` | `03a._qu_t_thi_t_b_bluetooth_scanning` | [app](visual/app/03a.jpg) · [stitch](visual/stitch/03a.jpg) | Khớp | 10/10 | — | — | — |
| 03b | Xác nhận ghép đôi | `/devices/pair` | `03b._x_c_nh_n_gh_p_i_pairing_confirmation` | [app](visual/app/03b.jpg) · [stitch](visual/stitch/03b.jpg) | Khớp | 10/10 | — | — | — |
| 03c | Kết nối thành công | `/devices/success` | `03c._k_t_n_i_th_nh_c_ng_connection_success` | [app](visual/app/03c.jpg) · [stitch](visual/stitch/03c.jpg) | Khớp | 10/10 | — | — | — |
| 04 | Trang chủ | `/home` | `04._trang_ch_home_dashboard` | [app](visual/app/04.jpg) · [stitch](visual/stitch/04.jpg) | Khớp | 10/10 | — | Avatar dùng chữ viết tắt khi không có ảnh (Stitch: ảnh lỗi). | — |
| 05 | Sức khỏe | `/health` | `05._s_c_kh_e_health_overview` | [app](visual/app/05.jpg) · [stitch](visual/stitch/05.jpg) | Khớp | 10/10 | — | Sparkline cố định 310px tràn ngang ở 320px. | Đã sửa: sparkline co theo khung (max-w-full). |
| 06 | Chi tiết huyết áp | `/health/vitals/bloodPressure` | `06._chi_ti_t_huy_t_p_blood_pressure` | [app](visual/app/06.jpg) · [stitch](visual/stitch/06.jpg) | Khớp | 10/10 | — | Thêm nút "Nhập số đo" (Phase 11). | Chủ đích |
| 06a | Chi tiết nhịp tim | `/health/vitals/heartRate` | `06a._chi_ti_t_nh_p_tim_heart_rate` | [app](visual/app/06a.jpg) · [stitch](visual/stitch/06a.jpg) | Khớp | 10/10 | — | — | — |
| 06b | Chi tiết HRV | `/health/vitals/hrv` | `06b._chi_ti_t_hrv_hrv_detail` | [app](visual/app/06b.jpg) · [stitch](visual/stitch/06b.jpg) | Khớp | 10/10 | — | — | — |
| 06c | Chi tiết SpO₂ | `/health/vitals/spo2` | `06c._chi_ti_t_spo_spo_detail` | [app](visual/app/06c.jpg) · [stitch](visual/stitch/06c.jpg) | Khớp | 10/10 | — | — | — |
| 06d | Phân tích giấc ngủ | `/health/vitals/sleep` | `06d._ph_n_t_ch_gi_c_ng_sleep_analysis` | [app](visual/app/06d.jpg) · [stitch](visual/stitch/06d.jpg) | Khớp | 10/10 | — | — | — |
| 06e | Chi tiết vận động | `/health/vitals/activity` | `06e._chi_ti_t_v_n_ng_physical_activity` | [app](visual/app/06e.jpg) · [stitch](visual/stitch/06e.jpg) | Khớp | 10/10 | — | — | — |
| 07 | Nguy cơ đột quỵ | `/health/risk` | `07._nguy_c_t_qu_stroke_risk_profile` | [app](visual/app/07.jpg) · [stitch](visual/stitch/07.jpg) | Khớp | 10/10 | — | Nội dung yếu tố lấy từ dữ liệu. | — |
| 07a | Yếu tố nguy cơ & giải thích AI | `/health/risk/factors` | `07a._y_u_t_nguy_c_gi_i_th_ch_ai` | [app](visual/app/07a.jpg) · [stitch](visual/stitch/07a.jpg) | Khớp | 10/10 | — | — | — |
| 08 | PUSO AI — Trợ lý sức khỏe | `/ai` | `08._puso_ai_tr_l_s_c_kh_e` | [app](visual/app/08.jpg) · [stitch](visual/stitch/08.jpg) | Khớp | 10/10 | — | Ô nhập thiếu min-w-0: nút Gửi lệch khỏi màn ở 320px + cỡ chữ Rất lớn. | Đã sửa |
| 08a | PUSO AI — Chi tiết hội thoại | `/ai/conversation` | `08a._chi_ti_t_h_i_tho_i_puso_ai` | [app](visual/app/08a.jpg) · [stitch](visual/stitch/08a.jpg) | Khớp sau sửa | 10/10 | — | Thanh nhập hỏi tiếp bị thanh điều hướng che (không gõ được). Trạng thái rỗng khi chưa có hội thoại. | Đã sửa: neo trên thanh điều hướng qua biến --bottom-nav-h |
| 09 | Cảnh báo sức khỏe | `/alerts` | `09._c_nh_b_o_s_c_kh_e_alerts_center` | [app](visual/app/09.jpg) · [stitch](visual/stitch/09.jpg) | Khớp | 10/10 | — | Nhóm theo ngày từ dữ liệu. | — |
| 12a | Thêm người thân | `/family/add` | `12a._th_m_ng_i_th_n_add_member` | [app](visual/app/12a.jpg) · [stitch](visual/stitch/12a.jpg) | Khớp | 10/10 | — | — | — |
| 12b | Lời mời gia đình | `/family/invite` | `12b._l_i_m_i_gia_nh_invitation` | [app](visual/app/12b.jpg) · [stitch](visual/stitch/12b.jpg) | Khớp | 10/10 | — | — | — |
| 12c | Quyền chia sẻ gia đình | `/family/:memberId/permissions` | `12c._quy_n_chia_s_gia_nh_permissions` | [app](visual/app/12c.jpg) · [stitch](visual/stitch/12c.jpg) | Mở rộng có chủ đích | 10/10 | — | 5 mức chia sẻ + 10 phạm vi (Phase 11, DECISIONS #15+). | Chủ đích |
| 12d | Việc chăm sóc gia đình | `/family/tasks` | `12d._vi_c_ch_m_s_c_gia_nh_care_tasks` | [app](visual/app/12d.jpg) · [stitch](visual/stitch/12d.jpg) | Khớp | 10/10 | — | — | — |
| 13a | Đếm ngược SOS | `/emergency/countdown` | `13a._m_ng_c_sos_countdown` | [app](visual/app/13a.jpg) · [stitch](visual/stitch/13a.jpg) | Khớp | 10/10 | — | — | — |
| 13b | Theo dõi phản hồi SOS | `/emergency/tracking` | `13b._theo_d_i_ph_n_h_i_sos_tracking` | [app](visual/app/13b.jpg) · [stitch](visual/stitch/13b.jpg) | Khác theo dữ liệu | 10/10 | — | Không có sự kiện SOS đang chạy trong phiên kiểm tra → chỉ hiện bước 115 "chưa hỗ trợ". | Chủ đích (không giả lập thành công) |
| 13c | Thẻ y tế khẩn cấp | `/emergency/medical-card` | `13c._th_y_t_kh_n_c_p_medical_card` | [app](visual/app/13c.jpg) · [stitch](visual/stitch/13c.jpg) | Khớp | 10/10 | — | — | — |
| 15a | Thông tin bệnh viện | `/care/hospitals/:providerId` | `15a._th_ng_tin_b_nh_vi_n_hospital_profile` | [app](visual/app/15a.jpg) · [stitch](visual/stitch/15a.jpg) | Khớp | 10/10 | — | — | — |
| 15b | Tìm bác sĩ | `/care/doctors` | `15b._t_m_b_c_s_doctor_discovery` | [app](visual/app/15b.jpg) · [stitch](visual/stitch/15b.jpg) | Khớp | 0/10 | clipped-text | clipped-text là nhãn sr-only (dương tính giả). | Không cần sửa |
| 15c | Hồ sơ bác sĩ | `/care/doctors/:doctorId` | `15c._h_s_b_c_s_doctor_profile` | [app](visual/app/15c.jpg) · [stitch](visual/stitch/15c.jpg) | Khớp | 10/10 | — | — | — |
| 15d | Chọn ngày giờ khám | `/appointments/new/:doctorId` | `15d._ch_n_ng_y_gi_kh_m_date_time` | [app](visual/app/15d.jpg) · [stitch](visual/stitch/15d.jpg) | Khớp | 1/10 | off-viewport | Dải ngày cuộn ngang (off-viewport là chủ đích). | Không cần sửa |
| 15e | Xác nhận lịch khám | `/appointments/:appointmentId/confirmation` | `15e._x_c_nh_n_l_ch_kh_m_confirmation` | [app](visual/app/15e.jpg) · [stitch](visual/stitch/15e.jpg) | Khớp | 10/10 | — | — | — |
| 15f | Quản lý lịch khám | `/appointments` | `15f._qu_n_l_l_ch_kh_m_management` | [app](visual/app/15f.jpg) · [stitch](visual/stitch/15f.jpg) | Khớp | 10/10 | — | — | — |
| 16a | Thiết lập mục tiêu | `/plan/goals` | `16a._thi_t_l_p_m_c_ti_u_goal_setup` | [app](visual/app/16a.jpg) · [stitch](visual/stitch/16a.jpg) | Khớp | 10/10 | — | — | — |
| 16b | Tiến độ tuần | `/plan/weekly` | `16b._ti_n_tu_n_weekly_progress` | [app](visual/app/16b.jpg) · [stitch](visual/stitch/16b.jpg) | Khớp | 0/10 | clipped-text | clipped-text là nhãn sr-only (dương tính giả). | Không cần sửa |
| 17a | Đăng ký chương trình | `/prevention/enroll` | `17a._tham_gia_ch_ng_tr_nh_enrollment` | [app](visual/app/17a.jpg) · [stitch](visual/stitch/17a.jpg) | Khớp | 10/10 | — | — | — |
| 17b | Tiến độ chương trình | `/prevention/progress` | `17b._ti_n_tr_nh_ph_ng_ng_a_program_progress` | [app](visual/app/17b.jpg) · [stitch](visual/stitch/17b.jpg) | Khác theo dữ liệu | 10/10 | — | Dữ liệu demo: Bố chưa tham gia chương trình → trạng thái rỗng có nút tham gia. | — |
| 18a | Chi tiết hồ sơ y tế | `/records/:recordId` | `18a._chi_ti_t_h_s_y_t_record_detail` | [app](visual/app/18a.jpg) · [stitch](visual/stitch/18a.jpg) | Khớp | 10/10 | — | — | — |
| 18b | Tải lên tài liệu y tế | `/records/upload` | `18b._t_i_l_n_t_i_li_u_y_t_upload` | [app](visual/app/18b.jpg) · [stitch](visual/stitch/18b.jpg) | Khớp | 10/10 | — | — | — |
| 18c | Chia sẻ báo cáo sức khỏe | `/reports/share` | `18c._b_o_c_o_chia_s_y_t_report_sharing` | [app](visual/app/18c.jpg) · [stitch](visual/stitch/18c.jpg) | Khớp | 10/10 | — | — | — |
| 19a | Chẩn đoán thiết bị | `/devices/diagnostics` | `19a._ch_n_o_n_thi_t_b_device_diagnostics` | [app](visual/app/19a.jpg) · [stitch](visual/stitch/19a.jpg) | Khớp | 10/10 | — | — | — |
| 19b | Cập nhật phần mềm | `/devices/firmware` | `19b._c_p_nh_t_ph_n_m_m_firmware_update` | [app](visual/app/19b.jpg) · [stitch](visual/stitch/19b.jpg) | Khớp | 0/10 | clipped-text | clipped-text là nhãn sr-only (dương tính giả). | Không cần sửa |
| 21a | Quản lý chia sẻ dữ liệu | `/settings/privacy/sharing` | `21a._qu_n_l_chia_s_d_li_u_data_sharing` | [app](visual/app/21a.jpg) · [stitch](visual/stitch/21a.jpg) | Khớp | 10/10 | — | — | — |
| 21b | Lịch sử truy cập dữ liệu | `/settings/privacy/history` | `21b._l_ch_s_truy_c_p_d_li_u_access_history` | [app](visual/app/21b.jpg) · [stitch](visual/stitch/21b.jpg) | Khớp | 10/10 | — | — | — |
