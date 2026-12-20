/** Nội dung tĩnh (không phải số đo, không phải giá): cảm biến theo BOM vòng tay, câu luyện nói, câu hỏi PHQ-2. Mọi số liệu người dùng lấy từ máy chủ. */
export const BAND_SENSORS = [
  { id: 'ppg', icon: 'favorite', name: 'PPG MAX30102 (100 Hz)', reads: 'Nhịp tim, SpO₂, HRV, sàng lọc nhịp không đều', mode: 'Liên tục' },
  { id: 'ecg', icon: 'ecg_heart', name: 'ECG 1 đạo trình AD8232 (SparkFun SEN-12650)', reads: 'Điện tâm đồ 30 giây khi người đeo chạm điện cực', mode: 'Đo chủ động; bản sản phẩm nhắm MAX30001G' },
  { id: 'ntc', icon: 'device_thermostat', name: 'Nhiệt độ da (NTC)', reads: 'Lệch so với nền ban đêm của chính người đeo', mode: 'Liên tục' },
  { id: 'imu', icon: 'sensors', name: 'IMU gia tốc + con quay', reads: 'Bước chân, tư thế, 4 pha té ngã', mode: 'Liên tục, đệm 30 giây' },
  { id: 'radar', icon: 'radar', name: 'Radar IWRL6432', reads: 'Đám điểm cơ thể: thân trên mờ dần, điểm sát sàn, cụm nằm yên', mode: 'Chỉ bật khi IMU thấy pha 2 (rơi tự do). Không quét định kỳ' },
]

export const SPEECH_LINES = ['Hôm nay trời đẹp, tôi đi bộ quanh nhà.', 'Con gái tôi tên là Minh Anh.', 'Tôi uống thuốc huyết áp vào buổi sáng.']

export const PHQ2 = ['Ít hứng thú hoặc ít vui thích khi làm việc', 'Cảm thấy buồn, chán nản hoặc tuyệt vọng']

export const PHQ_OPTS = ['Không ngày nào', 'Vài ngày', 'Hơn một nửa số ngày', 'Gần như mỗi ngày']
