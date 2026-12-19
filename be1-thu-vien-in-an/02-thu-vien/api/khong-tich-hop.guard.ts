import { CanActivate, Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { AppError } from '../../src/chung/loi';

/**
 * Chặn các thao tác mà phần mềm thư viện của trường đảm nhận khi đã tích hợp (ILS_MODE khác NONE):
 * mượn/trả tại quầy, biên mục, báo mất/hỏng, kiểm kê, đặt trước. Thủ thư làm trên phần mềm thư viện như hiện nay.
 */
@Injectable()
export class KhongTichHopGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  canActivate() {
    if (this.cfg.ils.mode !== 'NONE') {
      throw new AppError(409, 'MANAGED_BY_ILS', 'Thao tác này làm trên phần mềm thư viện của trường', { ils_mode: this.cfg.ils.mode });
    }
    return true;
  }
}
