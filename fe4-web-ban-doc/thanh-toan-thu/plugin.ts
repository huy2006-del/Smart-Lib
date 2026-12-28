import type { Plugin } from 'vite'

/**
 * Thanh toán thử (chỉ có khi chạy `npm run dev`). BE 2 chưa xong nên không có cổng nào báo "đã nhận tiền";
 * máy chủ dev đóng vai BE 2, gọi đúng API nội bộ của BE 1 (SQ-05, SQ-11) để khoản phạt chuyển sang PAID.
 * SERVICE_TOKEN nằm ở phía Node, không gửi xuống trình duyệt. Bản build không có đường dẫn này.
 */
export function thanhToanThu({ be1, token }: { be1: string; token: string }): Plugin {
  return {
    name: 'thanh-toan-thu',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__thu/tra-phat', async (req, res) => {
        const tra = (status: number, body: string) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(body)
        }
        // Bắt buộc JSON để trang khác không gửi form chéo tới máy dev được
        if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json'))
          return tra(405, JSON.stringify({ code: 'METHOD_NOT_ALLOWED', message: 'Chỉ nhận POST JSON' }))
        try {
          let raw = ''
          for await (const c of req) raw += c
          const { fine_id, payment_ref, amount } = JSON.parse(raw)
          const r = await fetch(`${be1}/internal/payments/fines/${encodeURIComponent(fine_id)}/succeeded`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Service-Token': token },
            body: JSON.stringify({ payment_ref, amount }),
          })
          tra(r.status, await r.text())
        } catch (e) {
          tra(502, JSON.stringify({ code: 'TEST_PAYMENT_FAILED', message: `Không gọi được BE 1: ${e}` }))
        }
      })
    },
  }
}
