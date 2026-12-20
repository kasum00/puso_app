/**
 * Screen Registry: nguồn sự thật cho toàn bộ 75 màn hình Stitch (+ bảng Interactive States).
 * `file` là tên file trang trong src/features/<module>/pages. Trạng thái triển khai được suy ra từ việc file có tồn tại hay không.
 */
export interface ScreenDef {
  id: string
  name: string
  src: string // thư mục Stitch gốc
  module: string
  path: string
  file: string
  tab?: 'home' | 'health' | 'family' | 'care' | 'profile'
  /** Kiểm soát quyền ở route level (xem components/access/ScreenGate). */
  access?: { scope: AccessScope; owner: 'active' | 'alert' | 'record' | 'appointment'; param?: string; back?: string }
}
import type { AccessScope } from '@/types/domain'
const ACCESS: Record<string, ScreenDef['access']> = {
  '06': { scope: 'vitals', owner: 'active' }, '06a': { scope: 'vitals', owner: 'active' }, '06b': { scope: 'vitals', owner: 'active' },
  '06c': { scope: 'vitals', owner: 'active' }, '06d': { scope: 'vitals', owner: 'active' }, '06e': { scope: 'vitals', owner: 'active' },
  '71': { scope: 'vitals', owner: 'active' },
  '07': { scope: 'insights', owner: 'active' }, '07a': { scope: 'insights', owner: 'active' },
  '10': { scope: 'alerts', owner: 'alert', param: 'alertId', back: '/alerts' },
  '18a': { scope: 'records', owner: 'record', param: 'recordId', back: '/records' },
  '15e': { scope: 'appointments', owner: 'appointment', param: 'appointmentId', back: '/appointments' },
  '75': { scope: 'appointments', owner: 'appointment', param: 'appointmentId', back: '/appointments' },
}
const S = (id: string, name: string, src: string, module: string, path: string, file: string, tab?: ScreenDef['tab']): ScreenDef => ({ id, name, src, module, path, file, tab, ...(ACCESS[id] ? { access: ACCESS[id] } : {}) })

export const SCREENS: ScreenDef[] = [
  S('01', 'Chào mừng', '01._ch_o_m_ng_welcome_screen', 'onboarding', '/welcome', 'Welcome'),
  S('02', 'Đăng nhập', '02._ng_nh_p_login', 'auth', '/login', 'Login'),
  S('02a', 'Đăng ký tài khoản', '02a._ng_k_registration', 'auth', '/register', 'Registration'),
  S('02b', 'Xác thực OTP', '02b._x_c_th_c_otp_otp_verification', 'auth', '/register/otp', 'OtpVerification'),
  S('02c', 'Chọn vai trò sử dụng', '02c._ch_n_vai_tr_user_role_selection', 'onboarding', '/onboarding/role', 'RoleSelection'),
  S('02d', 'Hồ sơ sức khỏe cá nhân', '02d._h_s_s_c_kh_e_c_nh_n_health_profile', 'onboarding', '/onboarding/profile', 'HealthProfileSetup'),
  S('02e', 'Tiền sử bệnh lý', '02e._ti_n_s_b_nh_l_medical_history', 'onboarding', '/onboarding/history', 'MedicalHistory'),
  S('02f', 'Đồng thuận dữ liệu sức khỏe', '02f._ng_thu_n_d_li_u_initial_data_consent', 'onboarding', '/onboarding/consent', 'InitialConsent'),
  S('03', 'Kết nối PUSO Watch', '03._k_t_n_i_puso_watch_connect_watch', 'devices', '/onboarding/watch', 'ConnectWatch'),
  S('03a', 'Quét Bluetooth', '03a._qu_t_thi_t_b_bluetooth_scanning', 'devices', '/devices/scan', 'BluetoothScanning'),
  S('03b', 'Xác nhận ghép đôi', '03b._x_c_nh_n_gh_p_i_pairing_confirmation', 'devices', '/devices/pair', 'PairingConfirmation'),
  S('03c', 'Kết nối thành công', '03c._k_t_n_i_th_nh_c_ng_connection_success', 'devices', '/devices/success', 'ConnectionSuccess'),
  S('04', 'Trang chủ', '04._trang_ch_home_dashboard', 'dashboard', '/home', 'Home', 'home'),
  S('05', 'Sức khỏe', '05._s_c_kh_e_health_overview', 'health', '/health', 'HealthOverview', 'health'),
  S('06', 'Chi tiết huyết áp', '06._chi_ti_t_huy_t_p_blood_pressure', 'health', '/health/vitals/bloodPressure', 'VitalDetail', 'health'),
  S('06a', 'Chi tiết nhịp tim', '06a._chi_ti_t_nh_p_tim_heart_rate', 'health', '/health/vitals/heartRate', 'VitalDetail', 'health'),
  S('06b', 'Chi tiết HRV', '06b._chi_ti_t_hrv_hrv_detail', 'health', '/health/vitals/hrv', 'VitalDetail', 'health'),
  S('06c', 'Chi tiết SpO₂', '06c._chi_ti_t_spo_spo_detail', 'health', '/health/vitals/spo2', 'VitalDetail', 'health'),
  S('06d', 'Phân tích giấc ngủ', '06d._ph_n_t_ch_gi_c_ng_sleep_analysis', 'health', '/health/vitals/sleep', 'VitalDetail', 'health'),
  S('06e', 'Chi tiết vận động', '06e._chi_ti_t_v_n_ng_physical_activity', 'health', '/health/vitals/activity', 'VitalDetail', 'health'),
  S('07', 'Nguy cơ đột quỵ', '07._nguy_c_t_qu_stroke_risk_profile', 'risk', '/health/risk', 'StrokeRisk', 'health'),
  S('07a', 'Yếu tố nguy cơ & giải thích AI', '07a._y_u_t_nguy_c_gi_i_th_ch_ai', 'risk', '/health/risk/factors', 'RiskFactors', 'health'),
  S('08', 'PUSO AI — Trợ lý sức khỏe', '08._puso_ai_tr_l_s_c_kh_e', 'ai', '/ai', 'AiAssistant', 'health'),
  S('08a', 'PUSO AI — Chi tiết hội thoại', '08a._chi_ti_t_h_i_tho_i_puso_ai', 'ai', '/ai/conversation', 'AiConversation', 'health'),
  S('09', 'Cảnh báo sức khỏe', '09._c_nh_b_o_s_c_kh_e_alerts_center', 'alerts', '/alerts', 'AlertsCenter', 'health'),
  S('10', 'Chi tiết cảnh báo', '10._chi_ti_t_c_nh_b_o_alert_detail', 'alerts', '/alerts/:alertId', 'AlertDetail', 'health'),
  S('11', 'Gia đình', '11._gia_nh_family_dashboard', 'family', '/family', 'FamilyDashboard', 'family'),
  S('12', 'Sức khỏe người thân', '12._s_c_kh_e_ng_i_th_n_family_detail', 'family', '/family/:memberId', 'FamilyMemberDetail', 'family'),
  S('12a', 'Thêm người thân', '12a._th_m_ng_i_th_n_add_member', 'family', '/family/add', 'AddMember', 'family'),
  S('12b', 'Lời mời gia đình', '12b._l_i_m_i_gia_nh_invitation', 'family', '/family/invite', 'Invitation', 'family'),
  S('12c', 'Quyền chia sẻ gia đình', '12c._quy_n_chia_s_gia_nh_permissions', 'family', '/family/:memberId/permissions', 'FamilyPermissions', 'family'),
  S('12d', 'Việc chăm sóc gia đình', '12d._vi_c_ch_m_s_c_gia_nh_care_tasks', 'family', '/family/tasks', 'CareTasks', 'family'),
  S('13', 'Khẩn cấp SOS', '13._kh_n_c_p_sos_emergency_sos', 'emergency', '/emergency', 'EmergencySos'),
  S('13a', 'Đếm ngược SOS', '13a._m_ng_c_sos_countdown', 'emergency', '/emergency/countdown', 'SosCountdown'),
  S('13b', 'Theo dõi phản hồi SOS', '13b._theo_d_i_ph_n_h_i_sos_tracking', 'emergency', '/emergency/tracking', 'SosTracking'),
  S('13c', 'Thẻ y tế khẩn cấp', '13c._th_y_t_kh_n_c_p_medical_card', 'emergency', '/emergency/medical-card', 'MedicalCard'),
  S('14', 'Chăm sóc', '14._ch_m_s_c_care_services', 'care', '/care', 'CareServices', 'care'),
  S('15', 'Tìm bệnh viện', '15._t_m_b_nh_vi_n_hospital_discovery', 'appointments', '/care/hospitals', 'HospitalDiscovery', 'care'),
  S('15a', 'Thông tin bệnh viện', '15a._th_ng_tin_b_nh_vi_n_hospital_profile', 'appointments', '/care/hospitals/:providerId', 'HospitalProfile', 'care'),
  S('15b', 'Tìm bác sĩ', '15b._t_m_b_c_s_doctor_discovery', 'appointments', '/care/doctors', 'DoctorDiscovery', 'care'),
  S('15c', 'Hồ sơ bác sĩ', '15c._h_s_b_c_s_doctor_profile', 'appointments', '/care/doctors/:doctorId', 'DoctorProfile', 'care'),
  S('15d', 'Chọn ngày giờ khám', '15d._ch_n_ng_y_gi_kh_m_date_time', 'appointments', '/appointments/new/:doctorId', 'DateTimePicker'),
  S('15e', 'Xác nhận lịch khám', '15e._x_c_nh_n_l_ch_kh_m_confirmation', 'appointments', '/appointments/:appointmentId/confirmation', 'AppointmentConfirmation'),
  S('15f', 'Quản lý lịch khám', '15f._qu_n_l_l_ch_kh_m_management', 'appointments', '/appointments', 'AppointmentManagement', 'care'),
  S('16', 'Kế hoạch sức khỏe cá nhân', '16._k_ho_ch_s_c_kh_e_health_plan', 'prevention', '/plan', 'HealthPlan', 'care'),
  S('16a', 'Thiết lập mục tiêu', '16a._thi_t_l_p_m_c_ti_u_goal_setup', 'prevention', '/plan/goals', 'GoalSetup'),
  S('16b', 'Tiến độ tuần', '16b._ti_n_tu_n_weekly_progress', 'prevention', '/plan/weekly', 'WeeklyProgress', 'care'),
  S('17', 'Chương trình phòng ngừa đột quỵ', '17._ph_ng_ng_a_t_qu_prevention_program', 'prevention', '/prevention', 'PreventionProgram', 'care'),
  S('17a', 'Đăng ký chương trình', '17a._tham_gia_ch_ng_tr_nh_enrollment', 'prevention', '/prevention/enroll', 'ProgramEnrollment'),
  S('17b', 'Tiến độ chương trình', '17b._ti_n_tr_nh_ph_ng_ng_a_program_progress', 'prevention', '/prevention/progress', 'ProgramProgress', 'care'),
  S('18', 'Hồ sơ y tế hợp nhất', '18._h_s_s_c_kh_e_unified_records', 'records', '/records', 'HealthRecords', 'profile'),
  S('18a', 'Chi tiết hồ sơ y tế', '18a._chi_ti_t_h_s_y_t_record_detail', 'records', '/records/:recordId', 'RecordDetail', 'profile'),
  S('18b', 'Tải lên tài liệu y tế', '18b._t_i_l_n_t_i_li_u_y_t_upload', 'records', '/records/upload', 'DocumentUpload'),
  S('18c', 'Chia sẻ báo cáo sức khỏe', '18c._b_o_c_o_chia_s_y_t_report_sharing', 'reports', '/reports/share', 'ReportSharing', 'profile'),
  S('19', 'Quản lý thiết bị', '19._qu_n_l_thi_t_b_device_management', 'devices', '/devices', 'DeviceManagement', 'profile'),
  S('19a', 'Chẩn đoán thiết bị', '19a._ch_n_o_n_thi_t_b_device_diagnostics', 'devices', '/devices/diagnostics', 'DeviceDiagnostics', 'profile'),
  S('19b', 'Cập nhật phần mềm', '19b._c_p_nh_t_ph_n_m_m_firmware_update', 'devices', '/devices/firmware', 'FirmwareUpdate'),
  S('20', 'Cá nhân', '20._c_nh_n_profile', 'settings', '/profile', 'Profile', 'profile'),
  S('21', 'Quyền riêng tư & đồng thuận', '21._quy_n_ri_ng_t_ng_thu_n_privacy_center', 'privacy', '/settings/privacy', 'PrivacyCenter', 'profile'),
  S('21a', 'Quản lý chia sẻ dữ liệu', '21a._qu_n_l_chia_s_d_li_u_data_sharing', 'privacy', '/settings/privacy/sharing', 'DataSharing', 'profile'),
  S('21b', 'Lịch sử truy cập dữ liệu', '21b._l_ch_s_truy_c_p_d_li_u_access_history', 'privacy', '/settings/privacy/history', 'AccessHistory', 'profile'),
  S('22', 'Trung tâm thông báo', '22._trung_t_m_th_ng_b_o_notification_center', 'notifications', '/notifications', 'NotificationCenter', 'profile'),
  S('23', 'Cài đặt trợ năng', '23._c_i_t_tr_n_ng_accessibility_settings', 'settings', '/settings/accessibility', 'AccessibilitySettings', 'profile'),
  S('24', 'Quản lý gói dịch vụ', '24._qu_n_l_g_i_d_ch_v_subscription', 'settings', '/settings/subscription', 'Subscription', 'profile'),
  S('25', 'Trợ giúp & hỗ trợ', '25._tr_gi_p_h_tr_help_support', 'settings', '/help', 'HelpSupport', 'profile'),
  S('66', 'Trung tâm quản lý thuốc', '66._trung_t_m_qu_n_l_thu_c_medication_center', 'medication', '/medications', 'MedicationCenter', 'health'),
  S('67', 'Thêm thuốc và lịch uống', '67._th_m_thu_c_l_ch_u_ng_add_medication', 'medication', '/medications/new', 'AddMedication'),
  S('68', 'Lịch sử uống thuốc', '68._l_ch_s_u_ng_thu_c_adherence_history', 'medication', '/medications/history', 'AdherenceHistory', 'health'),
  S('69', 'Cơ sở y tế đã kết nối', '69._c_s_y_t_k_t_n_i_connected_providers', 'appointments', '/care/providers', 'ConnectedProviders', 'care'),
  S('70', 'Yêu cầu chia sẻ dữ liệu y tế', '70._y_u_c_u_chia_s_d_li_u_data_access_request', 'appointments', '/care/providers/:providerId/data-request', 'DataAccessRequest'),
  S('71', 'Nhập chỉ số thủ công', '71._nh_p_ch_s_th_c_ng_manual_entry', 'health', '/health/manual', 'ManualEntry'),
  S('72', 'Báo cáo sức khỏe cá nhân', '72._b_o_c_o_s_c_kh_e_c_nh_n_personal_report', 'reports', '/reports/personal', 'PersonalReport', 'profile'),
  S('73', 'Báo cáo sức khỏe gia đình', '73._b_o_c_o_s_c_kh_e_gia_nh_family_report', 'reports', '/reports/family', 'FamilyReport', 'profile'),
  S('74', 'Tóm tắt sự kiện cấp cứu', '74._t_m_t_t_s_ki_n_c_p_c_u_event_summary', 'emergency', '/emergency/summary', 'EmergencySummary'),
  S('75', 'Theo dõi sau khám', '75._theo_d_i_sau_kh_m_post_appointment_follow_up', 'appointments', '/appointments/:appointmentId/follow-up', 'FollowUp', 'care'),
]
export const INTERACTIVE_STATES_SCREEN = { id: 'm', name: 'Trạng thái tương tác', src: 'm._tr_ng_th_i_t_ng_t_c_interactive_states', path: '/dev/states' }

/**
 * Màn hình bổ sung ngoài 75 màn Stitch (kế hoạch LIFESTYLE_MEDICINE_PLAN, Phase 32+). Không có thiết kế Stitch: dùng lại design system.
 * Tách khỏi `SCREENS` để registry 75 màn (và các bài kiểm tra thị giác đã đóng băng) không đổi.
 */
const X = (id: string, name: string, path: string, file: string): ScreenDef => ({ id, name, src: '(không có — mở rộng Lifestyle Medicine)', module: 'lifestyle', path, file, tab: 'health' })
/** Hồ sơ nguy cơ dài hạn (Phase 39): 43 biến của tài liệu "Nguy cơ dài hạn"; câu hỏi tiền sử chuyển ra khỏi onboarding. */
/** PUSO Brain (Phase 43): MRI não — người dùng (B1–B2) và bác sĩ đọc ảnh đã xác minh (B3–B4). Gợi ý AI chỉ ở B4. */
const B = (id: string, name: string, path: string, file: string): ScreenDef => ({ id, name, src: '(không có — Phase 43, dùng lại design system)', module: 'brain', path, file, tab: 'care' })
const R = (id: string, name: string, path: string, file: string, access?: ScreenDef['access']): ScreenDef => ({ id, name, src: '(không có — Phase 39, dùng lại design system)', module: 'riskprofile', path, file, tab: 'profile', ...(access ? { access } : {}) })
/** Hệ sinh thái PUSO (Phase 45): CareLoop thuốc, Bếp PUSO, Tập cùng PUSO, Hội đồng AI có bác sĩ, Học, Thiện nguyện. Không có tab = toàn màn hình. */
const E = (id: string, name: string, path: string, file: string, tab?: ScreenDef['tab']): ScreenDef => ({ id, name, src: '(không có — Phase 45 Hệ sinh thái, dùng lại design system)', module: 'ecosystem', path, file, tab })
/** Phase 46 (19/12): hợp nhất app team, app trình diễn cũ và các bổ sung Phase 40–44 vào một app; dữ liệu trình diễn cục bộ. */
const P = (id: string, name: string, path: string, file: string, tab?: ScreenDef['tab']): ScreenDef => ({ id, name, src: '(không có — Phase 46 hợp nhất tính năng, dùng lại design system)', module: 'plus', path, file, tab })
export const EXTRA_SCREENS: ScreenDef[] = [
  X('L1', 'Lối sống (6 trụ cột)', '/lifestyle', 'LifestyleDashboard'),
  X('L2', 'Chi tiết trụ cột lối sống', '/lifestyle/:pillar', 'PillarDetail'),
  X('L3', 'Ghi nhận lối sống', '/lifestyle/:pillar/log', 'LifestyleLog'),
  X('L6', 'Nhắc nhở lối sống', '/lifestyle/reminders', 'LifestyleReminders'),
  X('L7', 'Báo cáo lối sống', '/lifestyle/report', 'LifestyleReport'),
  R('R1', 'Hồ sơ nguy cơ dài hạn', '/profile/risk-profile', 'RiskProfile'),
  R('R2', 'Nhóm câu hỏi hồ sơ nguy cơ', '/profile/risk-profile/:group', 'RiskProfileGroup'),
  R('R3', 'Đọc chỉ số từ giấy tờ', '/records/:recordId/read', 'DocumentReview', { scope: 'records', owner: 'record', param: 'recordId', back: '/records' }),
  B('B1', 'MRI não của tôi (PUSO Brain)', '/brain', 'BrainStudies'),
  B('B2', 'Chi tiết ca MRI não', '/brain/:studyId', 'BrainStudy'),
  B('B3', 'Ca MRI chờ đọc (bác sĩ)', '/brain/reader', 'ReaderWorklist'),
  B('B4', 'Đọc và ký ca MRI (bác sĩ)', '/brain/reader/:studyId', 'ReaderStudy'),
  E('E0', 'Hệ sinh thái PUSO', '/eco', 'EcoHub', 'home'),
  E('E1', 'CareLoop: thuốc của cả nhà', '/careloop', 'CareLoop', 'family'),
  E('E2', 'Màn hình của Bố (chế độ người cao tuổi)', '/careloop/elder', 'ElderMode'),
  E('E3', 'Người chăm sóc: việc trong ngày', '/careloop/caregiver', 'Caregiver', 'family'),
  E('E4', 'Giọng người thân', '/careloop/voices', 'VoiceStudio', 'family'),
  E('E5', 'Báo cáo 1 trang cho bác sĩ', '/careloop/report', 'DoctorReport', 'family'),
  E('E6', 'Bếp PUSO', '/kitchen', 'Kitchen', 'health'),
  E('E7', 'Ghi bữa ăn', '/kitchen/log', 'MealLog', 'health'),
  E('E8', 'Mâm cơm cả nhà', '/kitchen/tray', 'FamilyTray', 'health'),
  E('E9', 'Tập cùng PUSO', '/coach', 'Coach', 'health'),
  E('E10', 'Buổi tập có camera', '/coach/:exId', 'CoachSession'),
  E('E11', 'Hội đồng AI có bác sĩ', '/council', 'Council', 'care'),
  E('E12', 'Học cùng PUSO', '/learn', 'Learn', 'care'),
  E('E13', 'Bài học', '/learn/:courseId', 'Lesson', 'care'),
  E('E14', 'Thiện nguyện', '/give', 'Give', 'care'),
  P('P0', 'Tất cả tính năng', '/features', 'AllFeatures', 'home'),
  P('P1', 'Vòng tay của Bố', '/band', 'BandCenter', 'health'),
  P('P2', 'Điện tâm đồ 30 giây', '/band/ecg', 'EcgSpot'),
  P('P3', 'Khi Bố bị té', '/band/fall', 'FallChain'),
  P('P4', 'Ca khẩn cấp hai tầng, SOS giọng nói', '/emergency/case', 'EmergencyCase'),
  P('P5', 'Đọc đơn thuốc', '/rx', 'RxReader', 'health'),
  P('P6', 'Nhận dạng viên thuốc', '/rx/pill', 'PillCheck', 'health'),
  P('P7', 'PUSO Recovery', '/recovery', 'Recovery', 'care'),
  P('P8', 'Luyện tập sơ cứu', '/train', 'FirstAidTraining', 'care'),
  P('P9', 'Ghi buổi tập', '/workout', 'Workout', 'health'),
  P('P10', 'Xu khỏe mạnh', '/rewards', 'Rewards', 'care'),
  P('P11', 'Dịch vụ và gói PUSO', '/services', 'Services', 'care'),
  P('P12', 'Bệnh viện gần bạn', '/nearby', 'Nearby', 'care'),
  P('P13', 'Lời nhắn gợi ý', '/nudges', 'FamilyNudges', 'family'),
  P('P14', 'Nhật ký nhanh', '/quicklog', 'QuickLog', 'health'),
  { id: 'U1', name: 'Thông tin cá nhân (sửa)', src: '(không có — sửa hồ sơ sau đăng ký, tách khỏi onboarding)', module: 'settings', path: '/profile/body', file: 'BodyProfileEdit', tab: 'profile' },
]
