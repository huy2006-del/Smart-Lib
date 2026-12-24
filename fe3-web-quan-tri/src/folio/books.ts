export const categories = { Typography: 'Kiểu chữ', Branding: 'Thương hiệu', Posters: 'Áp phích', Layout: 'Bố cục' }

export const books = [
  { id: 0, title: 'GRID', author: 'Ines Vahl', category: 'Layout', pages: 248, year: 2023, score: 4.9,
    cover: '#ecebe6', spine: '#cfccc4', end: '#1a1a1a', note: 'Tìm hiểu lưới mô-đun qua 60 bố cục, từ bảng giờ tàu đến những bức tường trong bảo tàng.' },
  { id: 1, title: 'LOUD', author: 'Marco Teller', category: 'Posters', pages: 192, year: 2024, score: 4.7,
    cover: '#f26b1d', spine: '#c9520f', end: '#141414', note: 'Cách dùng tỉ lệ, tương phản và những cú cắt táo bạo để áp phích thu hút ánh nhìn.' },
  { id: 2, title: 'Rules of Marks', author: 'Juno Okafor', category: 'Branding', pages: 212, year: 2024, score: 4.8,
    cover: '#efe6d4', spine: '#1f4fd6', end: '#f26b1d', note: 'Từ hình tròn đến biểu tượng thương hiệu. Khám phá ngôn ngữ của những dấu hiệu quen thuộc.' },
  { id: 3, title: 'Shaping Identity', author: 'Elena Marsh', category: 'Branding', pages: 304, year: 2022, score: 4.9,
    cover: '#1f4a3a', spine: '#163629', end: '#efe6d4', note: 'Bước vào quá trình xây dựng hệ thống nhận diện của mười hai studio thiết kế.' },
  { id: 4, title: 'Make it Matter', author: 'Theo Brandt', category: 'Typography', pages: 176, year: 2025, score: 4.6,
    cover: '#c9b8ee', spine: '#a995d8', end: '#f7d23e', note: 'Những bài viết ngắn về chữ trên biển báo, bao bì và biểu ngữ, cùng cách giúp người đọc tiếp nhận thông tin.' },
  { id: 5, title: 'Type Weather', author: 'Ada Kowal', category: 'Typography', pages: 228, year: 2024, score: 4.8,
    cover: '#1d4fd6', spine: '#153ba3', end: '#f4f1ea', note: 'Vì sao có những con chữ gợi cảm giác ấm áp? Một bản đồ cảm xúc của 400 kiểu chữ.' },
  { id: 6, title: 'Small Ideas, Big Change', author: 'Rui Sato', category: 'Posters', pages: 160, year: 2023, score: 4.5,
    cover: '#f0491f', spine: '#c23612', end: '#141414', note: 'Mỗi trang một ý tưởng. Cuốn sổ tay nhỏ dành cho người muốn dùng thiết kế để tạo thay đổi.' },
  { id: 7, title: 'Quiet Systems', author: 'Noor Haddad', category: 'Layout', pages: 196, year: 2022, score: 4.7,
    cover: '#b9b7b2', spine: '#8f8d88', end: '#141414', note: 'Khoảng trắng, nhịp điệu và cách tổ chức những trang sách, giao diện dễ đọc.' },
  { id: 8, title: 'Colour Is a Verb', author: 'Lena Fosse', category: 'Posters', pages: 184, year: 2025, score: 4.6,
    cover: '#ec3d8c', spine: '#bf2a6c', end: '#ffe066', note: '120 bảng màu cho thấy màu sắc có thể thay đổi cảm nhận về một căn phòng, trang sách hay thương hiệu.' },
  { id: 9, title: 'Letters in Motion', author: 'Kai Mendez', category: 'Typography', pages: 220, year: 2025, score: 4.8,
    cover: '#121212', spine: '#000000', end: '#d7ff3a', note: 'Thời gian, nhịp điệu và cách làm chữ chuyển động mà vẫn giữ trọn ý nghĩa.' },
  { id: 10, title: 'The Honest Page', author: 'Clara Weiss', category: 'Layout', pages: 264, year: 2021, score: 4.9,
    cover: '#f4f0e6', spine: '#d8d2c3', end: '#d62b20', note: 'Phân cấp, độ dài dòng và nghệ thuật dàn trang tôn trọng thời gian của người đọc.' },
  { id: 11, title: 'Signal & Noise', author: 'Omar Reyes', category: 'Branding', pages: 236, year: 2024, score: 4.7,
    cover: '#f5e72d', spine: '#d6c61b', end: '#141414', note: 'Làm sao để một thương hiệu được nhận ra giữa đám đông mà không phải lên tiếng lớn hơn?' },
] as const

export type Book = typeof books[number]

export const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
