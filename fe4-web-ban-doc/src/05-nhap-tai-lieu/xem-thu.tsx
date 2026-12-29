/**
 * Trang chạy riêng phần 05 khi App.tsx chưa gắn (chỉ có ở `npm run dev`, không nằm trong bản build).
 * Đăng nhập ở trang chủ trước, rồi mở /src/05-nhap-tai-lieu/xem-thu.html trong cùng tab.
 */
import '@fontsource/be-vietnam-pro/latin-400.css'
import '@fontsource/be-vietnam-pro/vietnamese-400.css'
import '@fontsource/be-vietnam-pro/latin-600.css'
import '@fontsource/be-vietnam-pro/vietnamese-600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { phienHienTai } from '../chung/api'
import '../chung/tokens.css'
import '../chung/khung.css'
import { NhapTaiLieu } from './NhapTaiLieu'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {phienHienTai() ? (
      <NhapTaiLieu />
    ) : (
      <p className="wrap trong">
        Chưa đăng nhập. <a href="/">Đăng nhập ở trang chủ</a> rồi mở lại trang này trong cùng tab.
      </p>
    )}
  </StrictMode>,
)
