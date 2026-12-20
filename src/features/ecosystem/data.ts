/** Nội dung tĩnh (bài tập, bài học, ý tưởng). Không có số liệu sức khỏe nào ở đây: mọi số đo, bữa ăn, cữ thuốc đọc từ máy chủ. */
export interface Exercise { id: string; kind: 'chair_stand' | 'sit_to_stand' | 'arm_raise' | 'squat'; name: string; who: string; seconds?: number; target?: number; steps: string[]; source: string; safety: string }
export const EXERCISES: Exercise[] = [
  { id: 'steadi-30s', kind: 'chair_stand', name: 'Kiểm tra đứng lên ngồi xuống 30 giây', who: 'Người từ 60 tuổi, đánh giá nguy cơ té ngã', seconds: 30,
    steps: ['Ghế có lưng tựa, không tay vịn, áp sát tường', 'Ngồi giữa ghế, hai bàn chân đặt phẳng trên sàn', 'Khoanh hai tay trước ngực, lưng thẳng', 'Nghe hiệu lệnh "Bắt đầu", đứng thẳng hẳn rồi ngồi xuống, lặp lại trong 30 giây'],
    source: 'CDC STEADI: 30-Second Chair Stand', safety: 'Cần một người đứng cạnh. Dừng ngay nếu chóng mặt, đau ngực hoặc khó thở.' },
  { id: 'sts-otago', kind: 'sit_to_stand', name: 'Tập đứng lên ngồi xuống', who: 'Người cao tuổi, người sau đột quỵ đã được bác sĩ cho tập', target: 10,
    steps: ['Ngồi sát mép ghế, hai chân rộng bằng hông', 'Nghiêng người ra trước, đứng lên từ từ', 'Ngồi xuống chậm, có kiểm soát'], source: 'Chương trình Otago phòng té ngã (bài tập sức mạnh)', safety: 'Tập trong khả năng. Có thể vịn bàn nếu được hướng dẫn.' },
  { id: 'arm-raise', kind: 'arm_raise', name: 'Nâng tay ngang vai', who: 'Phục hồi vai, người sau đột quỵ (theo chỉ định)', target: 10,
    steps: ['Đứng hoặc ngồi thẳng, hai tay xuôi theo người', 'Nâng hai tay sang ngang tới ngang vai', 'Hạ tay chậm. PUSO so sánh tầm vận động tay trái và tay phải'], source: 'Bài tập tầm vận động khớp vai cơ bản', safety: 'Không cố nâng qua chỗ đau.' },
  { id: 'squat', kind: 'squat', name: 'Squat cơ bản', who: 'Người trẻ khỏe mạnh', target: 15,
    steps: ['Hai chân rộng bằng vai', 'Hạ hông như ngồi ghế, gối không vượt quá mũi chân nhiều', 'Đứng thẳng hẳn lên'], source: 'Bài tập sức mạnh thân dưới', safety: 'Dừng nếu đau gối hoặc lưng.' },
]

export interface Course { id: string; title: string; who: string; minutes: number; cards: { h: string; b: string }[]; quiz: { q: string; options: string[]; answer: number; why: string }[] }
export const COURSES: Course[] = [
  { id: 'ai-safe', title: 'Dùng AI sức khỏe an toàn', who: 'Mọi thành viên gia đình', minutes: 4,
    cards: [
      { h: 'AI là gì trong y tế', b: 'AI là phần mềm học từ dữ liệu để tìm quy luật và đưa ra gợi ý. Hiện AI được dùng nhiều nhất trong đọc ảnh chụp, ghi chép lâm sàng và dự báo nguy cơ.' },
      { h: 'AI có thể sai', b: 'Mô hình học từ dữ liệu thiếu đại diện có thể sai với một số nhóm người. Vì vậy mọi gợi ý y khoa của PUSO đều phải qua bác sĩ trước khi thành hành động.' },
      { h: 'Đừng dán thông tin cá nhân vào chatbot lạ', b: 'Tên, số điện thoại, kết quả xét nghiệm chỉ nhập trong ứng dụng được tổ chức y tế cho phép. PUSO xử lý trên máy chủ của PUSO tại Việt Nam.' },
      { h: 'Con người quyết định cuối cùng', b: 'AI giúp gợi ý và soạn thảo; bác sĩ và gia đình kiểm tra, sửa và quyết định.' },
    ],
    quiz: [{ q: 'AI gợi ý tăng liều thuốc huyết áp. Bạn làm gì?', options: ['Làm theo ngay', 'Hỏi bác sĩ điều trị trước', 'Hỏi thêm một chatbot khác'], answer: 1, why: 'Thay đổi thuốc luôn cần bác sĩ điều trị quyết định.' }] },
  { id: 'befast', title: 'Nhận biết đột quỵ BE FAST', who: 'Con cháu, người chăm sóc', minutes: 3,
    cards: [
      { h: 'B (Balance): Thăng bằng', b: 'Đột ngột chóng mặt, mất thăng bằng, đi loạng choạng.' }, { h: 'E (Eyes): Mắt', b: 'Đột ngột nhìn mờ hoặc mất thị lực một bên.' },
      { h: 'F (Face): Mặt', b: 'Méo miệng, một bên mặt xệ khi cười.' }, { h: 'A (Arm): Tay', b: 'Yếu hoặc tê một bên tay, không giơ được hai tay ngang nhau.' },
      { h: 'S (Speech): Lời nói', b: 'Nói khó, nói ngọng, không hiểu lời nói.' }, { h: 'T (Time): Thời gian', b: 'Gọi 115 ngay, ghi lại thời điểm bắt đầu triệu chứng. Không tự cho uống thuốc.' },
    ],
    quiz: [{ q: 'Bố đột ngột méo miệng, nói khó. Việc đầu tiên?', options: ['Cho bố nằm nghỉ xem sao', 'Gọi 115 và ghi giờ bắt đầu', 'Cho bố uống thuốc huyết áp'], answer: 1, why: 'Thời gian là não: gọi 115 ngay và ghi lại giờ bắt đầu.' }] },
  { id: 'meds-elder', title: 'Chăm người cao tuổi dùng nhiều thuốc', who: 'Người chăm sóc, con cháu', minutes: 4,
    cards: [
      { h: 'Một danh sách thuốc duy nhất', b: 'Ghi tên, hàm lượng, giờ uống, ai kê đơn. Mang theo mỗi lần đi khám.' },
      { h: 'Không tự ngưng hay đổi liều', b: 'Kể cả khi thấy khỏe hơn. Hỏi bác sĩ hoặc dược sĩ trước.' },
      { h: 'Quên một cữ', b: 'Không tự uống gấp đôi. Làm theo dặn dò riêng của bác sĩ cho từng thuốc.' },
      { h: 'Để ý sau khi uống', b: 'Chóng mặt khi đứng dậy, té ngã, phát ban: ghi lại và báo bác sĩ.' },
    ],
    quiz: [{ q: 'Bố quên cữ sáng, tới trưa mới nhớ. PUSO sẽ:', options: ['Nhắc uống gấp đôi cữ tối', 'Ghi bỏ lỡ và chỉ nhắc uống bù nếu bác sĩ đã dặn', 'Tự xóa cữ đó'], answer: 1, why: 'Cách xử lý cữ quên khác nhau theo từng thuốc, do bác sĩ dặn.' }] },
  { id: 'falls-home', title: 'Nhà an toàn, phòng té ngã', who: 'Gia đình có người cao tuổi', minutes: 3,
    cards: [
      { h: 'Lối đi thông thoáng', b: 'Dọn dây điện, thảm trơn, đồ vật trên lối đi.' }, { h: 'Đủ sáng', b: 'Đèn ngủ từ giường tới nhà vệ sinh.' },
      { h: 'Tay vịn', b: 'Lắp tay vịn ở nhà tắm và cầu thang.' }, { h: 'Kiểm tra sức mạnh chân', b: 'Làm bài đứng lên ngồi xuống 30 giây mỗi tháng trong PUSO và chia sẻ với bác sĩ.' },
    ],
    quiz: [{ q: 'Điều nào giúp giảm té ngã ban đêm?', options: ['Tắt hết đèn cho dễ ngủ', 'Đèn ngủ từ giường tới nhà vệ sinh', 'Trải thêm thảm mỏng'], answer: 1, why: 'Đủ ánh sáng trên đường đi vệ sinh ban đêm giúp giảm vấp ngã.' }] },
]

export interface Idea { id: string; title: string; problem: string; how: string; status: 'demo' | 'roadmap' }
export const NICHE_IDEAS: Idea[] = [
  { id: 'n1', title: 'Nhắc thuốc cho người không có smartphone', problem: 'Nhiều cụ chỉ dùng điện thoại phím hoặc không dùng điện thoại.', how: 'Vòng tay rung theo cữ; cuộc gọi thoại tự động phát giọng con cháu, cụ chỉ cần nói "rồi" hoặc bấm phím 1.', status: 'roadmap' },
  { id: 'n2', title: 'Sắp hết thuốc', problem: 'Hết thuốc giữa hai lần tái khám là lý do bỏ thuốc phổ biến.', how: 'Đếm số viên còn lại theo cữ đã xác nhận, báo con trước 7 ngày, đặt lịch tái khám hoặc nhà thuốc đối tác.', status: 'roadmap' },
  { id: 'n3', title: 'Đo chỉ số bằng ảnh màn hình máy đo', problem: 'Người chăm sóc gõ tay số đo dễ sai.', how: 'Chụp màn hình máy đo huyết áp, đường huyết; mô hình đọc ảnh chạy trên máy chủ PUSO điền sẵn, người chăm sóc xác nhận.', status: 'roadmap' },
  { id: 'n4', title: 'Người chăm sóc cũng cần được chăm sóc', problem: 'Con cháu và hộ lý kiệt sức nhưng không ai hỏi.', how: 'Câu hỏi ngắn mỗi tuần về giấc ngủ và áp lực của người chăm sóc, gợi ý chia việc trong gia đình.', status: 'roadmap' },
  { id: 'n5', title: 'Mùa Tết an toàn', problem: 'Ăn mặn, rượu bia, quên thuốc khi đi xa dịp Tết.', how: 'Chế độ Tết: nhắc thuốc theo múi giờ nơi về quê, gợi ý món ít muối, nhắc mang đủ thuốc.', status: 'roadmap' },
  { id: 'n6', title: 'Cụ khiếm thính hoặc khiếm thị', problem: 'Không nghe chuông, không đọc được chữ nhỏ.', how: 'Mẫu rung riêng cho từng cữ, đèn màu trên vòng tay, ảnh vỉ thuốc thật cỡ lớn, đọc to bằng giọng người thân.', status: 'demo' },
  { id: 'n7', title: 'Người dân tộc thiểu số', problem: 'Máy đọc tiếng Việt không có giọng tiếng dân tộc.', how: 'Con cháu ghi âm lời nhắc bằng tiếng mẹ đẻ; nhân viên y tế thôn bản có thể ghi hộ.', status: 'demo' },
  { id: 'n8', title: 'Phục hồi sau đột quỵ tại nhà', problem: 'Bài tập về nhà không ai kiểm tra đúng sai.', how: 'Camera đếm động tác, so tầm vận động tay trái và phải, gửi tiến trình cho chuyên viên phục hồi chức năng (PUSO Recovery).', status: 'demo' },
  { id: 'n9', title: 'Trạm y tế xã', problem: 'Trạm thiếu người để sàng lọc nguy cơ té ngã định kỳ.', how: 'Một máy tính có camera chạy bài STEADI cho cả thôn trong một buổi, kết quả về hồ sơ từng người.', status: 'roadmap' },
  { id: 'n10', title: 'Bữa ăn cả nhà, mỗi người một nhu cầu', problem: 'Bố cần ít muối, con tập gym cần nhiều đạm, nhưng cả nhà ăn chung một mâm.', how: 'Mâm cơm chung, PUSO chia khẩu phần và nước chấm theo từng người, lập danh sách đi chợ.', status: 'demo' },
]
export const CHARITY: Idea[] = [
  { id: 'c1', title: 'Giọng nói yêu thương', problem: 'Cụ sống một mình không có con cháu ghi âm lời nhắc.', how: 'Tình nguyện viên đã xác minh ghi âm lời nhắc thuốc; ghép với cụ qua trạm y tế xã.', status: 'roadmap' },
  { id: 'c2', title: 'Vòng tay 0 đồng', problem: 'Cụ nghèo sống một mình là nhóm cần theo dõi té ngã nhất nhưng ít khả năng mua thiết bị nhất.', how: 'Quỹ PUSO trích từ doanh thu và đóng góp doanh nghiệp tài trợ vòng tay, trạm y tế xã đề cử.', status: 'roadmap' },
  { id: 'c3', title: 'Bước chân thành suất cơm', problem: 'Người trẻ muốn giúp nhưng không biết bắt đầu.', how: 'Nhà tài trợ quy đổi bước chân của người dùng thành suất cơm ít muối cho cụ neo đơn.', status: 'roadmap' },
  { id: 'c4', title: 'Ngày hội tập cùng PUSO', problem: 'Người cao tuổi nông thôn ít được đánh giá sức mạnh chân.', how: 'Sinh viên tình nguyện mang máy tính có camera về xã, chạy bài STEADI miễn phí, hướng dẫn bài tập Otago.', status: 'roadmap' },
  { id: 'c5', title: 'Lớp BE FAST cho cả xóm', problem: 'Nhiều người không nhận ra dấu hiệu đột quỵ.', how: 'Khóa học 3 phút trong app; khi có đối tác, người hoàn thành được tặng suất khám sàng lọc.', status: 'roadmap' },
]
