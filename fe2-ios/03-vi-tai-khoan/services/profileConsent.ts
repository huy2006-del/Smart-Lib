/** UC-02: contract from BE1 routes /me and /me/consents.
 * All business authorization remains on BE1. Never use this UI guard as security.
 */
export type Profile = {
  user: { id: string; full_name: string; student_code: string | null; email: string; status: string };
  role: string | null;
  consent_required: boolean;
  consent_version: string;
  can_borrow: boolean;
  can_print: boolean;
  borrow_block_reasons: string[];
};
export type AcceptResult = { consent_version: string; accepted: boolean };
export type Policy = { version: string; title: string; paragraphs: readonly string[]; approved: boolean };
export interface ProfileConsentService {
  getProfile(): Promise<Profile>;
  acceptConsent(version: string): Promise<AcceptResult>;
}
export class ConsentError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = 'ConsentError'; this.code = code; }
}
export type ApiRequest = (path: string, init?: { method: 'GET' | 'POST'; body?: unknown }) => Promise<unknown>;
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ConsentError('BAD_RESPONSE', 'Phản hồi API không hợp lệ.');
  return value as Record<string, unknown>;
}
export function parseProfile(value: unknown): Profile {
  const x = object(value); const u = object(x.user);
  if (typeof u.id !== 'string' || typeof u.full_name !== 'string' || typeof u.email !== 'string' ||
    typeof u.status !== 'string' || (u.student_code !== null && typeof u.student_code !== 'string') ||
    typeof x.consent_required !== 'boolean' || typeof x.can_borrow !== 'boolean' || typeof x.can_print !== 'boolean' ||
    typeof x.consent_version !== 'string' || !x.consent_version ||
    !Array.isArray(x.borrow_block_reasons) || !x.borrow_block_reasons.every(s => typeof s === 'string') ||
    (x.role !== null && typeof x.role !== 'string'))
    throw new ConsentError('BAD_RESPONSE', 'Phản hồi hồ sơ thiếu trường bắt buộc.');
  return {
    user: { id: u.id, full_name: u.full_name, student_code: u.student_code, email: u.email, status: u.status },
    role: x.role, consent_required: x.consent_required, consent_version: x.consent_version,
    can_borrow: x.can_borrow, can_print: x.can_print, borrow_block_reasons: [...x.borrow_block_reasons] as string[],
  };
}
export function createProfileConsentApi(request: ApiRequest): ProfileConsentService {
  return {
    async getProfile() { return parseProfile(await request('/me', {method: 'GET'})); },
    async acceptConsent(version) {
      if (!version) throw new ConsentError('BAD_VERSION', 'Thiếu phiên bản điều khoản.');
      const x = object(await request('/me/consents', {method: 'POST', body: {consent_version: version}}));
      if (x.accepted !== true || x.consent_version !== version) throw new ConsentError('BAD_RESPONSE', 'BE chưa xác nhận đúng phiên bản.');
      return { accepted: true, consent_version: version };
    },
  };
}
/** Fail closed until fresh server profile is available; BE still enforces permissions. */
export function mayBorrow(profile: Profile | null): boolean {
  return !!profile && !profile.consent_required && profile.can_borrow && profile.user.status === 'ACTIVE';
}
export function mayPrint(profile: Profile | null): boolean {
  return !!profile && !profile.consent_required && profile.can_print && profile.user.status === 'ACTIVE';
}
export function canAcceptPolicy(profile: Profile | null, policy: Policy | undefined, mode: 'mock' | 'api'): boolean {
  return !!profile?.consent_required && !!policy && policy.version === profile.consent_version &&
    policy.paragraphs.length > 0 && (mode === 'mock' || policy.approved);
}
export function errorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as { code?: unknown; response?: { data?: { code?: unknown } } };
    // Adapters using Axios often put the BE code inside response.data.
    const code = e.response?.data?.code ?? e.code;
    if ((error as { response?: { status?: number } }).response?.status === 401) return '401';
    if (typeof code === 'string') return code;
  }
  return 'UNKNOWN';
}
export function errorMessage(error: unknown): string {
  switch (errorCode(error)) {
    case 'CONSENT_VERSION_MISMATCH': return 'Phiên bản điều khoản đã đổi. Vui lòng đọc bản mới và xác nhận lại.';
    case 'CONSENT_REQUIRED': return 'Bạn cần đồng ý phiên bản hiện hành để mượn sách hoặc in ấn.';
    case 'TOKEN_INVALID': case 'TOKEN_EXPIRED': case '401': return 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.';
    case 'BAD_RESPONSE': return 'Dữ liệu xác nhận chưa hợp lệ. Vui lòng tải lại hồ sơ.';
    case 'NETWORK_ERROR': return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
    default: return 'Chưa thể xác nhận hoặc tải hồ sơ. Vui lòng thử lại.';
  }
}
export const DEMO_POLICIES: Record<string, Policy> = {
  'DEMO-1': {version: 'DEMO-1', title: 'Điều khoản xử lý dữ liệu (mô phỏng)', approved: false,
    paragraphs: [
      'Thư viện cần dữ liệu hồ sơ và giao dịch để phục vụ các nghiệp vụ mượn, trả và in ấn.',
      'Bạn có thể xem thông tin tài khoản ngay cả khi chưa đồng ý. Mượn sách và gửi lệnh in mới sẽ bị giới hạn.',
      'Đây chỉ là nội dung thử nghiệm, không phải điều khoản chính thức của nhà trường.',
    ]},
  'DEMO-2': {version: 'DEMO-2', title: 'Điều khoản cập nhật (mô phỏng)', approved: false,
    paragraphs: [
      'Phiên bản minh họa mới: bạn cần đọc và xác nhận lại nội dung đồng ý.',
      'Các quyền mượn sách và in ấn chỉ được khôi phục sau khi bên máy chủ xác nhận.',
      'Đây chỉ là nội dung thử nghiệm, không phải điều khoản chính thức của nhà trường.',
    ]},
};
export function createMockProfileConsent() {
  let version = 'DEMO-1'; let acceptedVersion: string | null = null;
  let sessionExpired = false;
  let recordedAt: string | null = null; let failOnce = false; let blockedBorrow = false;
  const delay = () => new Promise<void>(resolve => setTimeout(resolve, 150));
  function profile(): Profile {
    const required = acceptedVersion !== version;
    const reasons = [...(required ? ['CONSENT_REQUIRED'] : []), ...(blockedBorrow ? ['HAS_OVERDUE'] : [])];
    return {user: {id:'mock-reader-01', full_name:'Nguyễn Minh An (mẫu)', student_code:'DEMO001', email:'reader@example.invalid', status:'ACTIVE'},
      role: null, consent_required: required, consent_version: version, can_borrow: reasons.length === 0,
      can_print: !required, borrow_block_reasons: reasons};
  }
  const check = () => { if (sessionExpired) throw new ConsentError('TOKEN_EXPIRED', 'Phiên đã hết hạn'); if (failOnce) { failOnce = false; throw new ConsentError('NETWORK_ERROR', 'Mô phỏng mất mạng'); } };
  const service: ProfileConsentService = {
    async getProfile() {await delay(); check(); return profile();},
    async acceptConsent(requested) {
      await delay(); check();
      if (requested !== version) throw new ConsentError('CONSENT_VERSION_MISMATCH', 'Phiên bản đã đổi.');
      if (acceptedVersion !== version) {acceptedVersion = version; recordedAt = new Date().toISOString();}
      return {accepted: true, consent_version: version};
    },
  };
  return {service, setVersion(next: 'DEMO-1' | 'DEMO-2') {version=next;},
    setSessionExpired(value: boolean) {sessionExpired=value;},
    reset() {sessionExpired=false;version='DEMO-1'; acceptedVersion=null; recordedAt=null; failOnce=false; blockedBorrow=false;},
    failNext() {failOnce=true;}, setOverdue(value: boolean) {blockedBorrow=value;},
    getRecordedAt() {return recordedAt;}, getProfileSnapshot: profile};
}
