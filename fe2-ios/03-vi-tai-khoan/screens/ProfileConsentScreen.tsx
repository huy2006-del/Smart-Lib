import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { canAcceptPolicy, errorCode, errorMessage, mayBorrow, mayPrint, type Policy, type Profile, type ProfileConsentService } from '../services/profileConsent';

type Props = {
  service: ProfileConsentService;
  mode: 'mock' | 'api';
  getPolicy: (version: string) => Policy | undefined;
  onProfileChange?: (profile: Profile | null) => void;
  onSessionExpired?: () => void;
  /** Use for the profile route or return to home after acceptance/defer. */
  onContinue?: () => void;
};
type ButtonProps = { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean };
function Button({ title, onPress, disabled, secondary }: ButtonProps) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled: !!disabled}}
    onPress={onPress} disabled={disabled} style={({pressed}) => [styles.button, secondary && styles.secondary,
      disabled && styles.disabled, pressed && !disabled && styles.pressed]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{title}</Text>
  </Pressable>;
}
function Permission({ label, allowed }: { label: string; allowed: boolean }) {
  return <View style={styles.permission}><Text style={styles.label}>{label}</Text>
    <Text style={[styles.status, allowed ? styles.ok : styles.warn]}>{allowed ? 'Được phép' : 'Bị giới hạn'}</Text></View>;
}
const reasons: Record<string, string> = { CONSENT_REQUIRED: 'Chưa đồng ý phiên bản hiện hành.',
  HAS_OVERDUE: 'Có sách quá hạn.', HAS_UNPAID_FINES: 'Có phí phạt chưa thanh toán.',
  ACCOUNT_LOCKED: 'Tài khoản bị khóa.', ACCOUNT_INACTIVE: 'Tài khoản không hoạt động.' };
export function ProfileConsentScreen({service, mode, getPolicy, onProfileChange, onSessionExpired, onContinue}: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [screen, setScreen] = useState<'profile' | 'consent'>('profile');
  const [notice, setNotice] = useState<{text:string; error:boolean} | null>(null);
  const [checked, setChecked] = useState(false);
  const seq = useRef(0);
  const mounted = useRef(true);
  const busy = useRef(false);
  const callback = useRef(onProfileChange);
  const expired = useRef(onSessionExpired);
  callback.current = onProfileChange;
  expired.current = onSessionExpired;
  const publish = useCallback((p: Profile | null) => {setProfile(p); callback.current?.(p);}, []);
  const showError = useCallback((e: unknown) => {
    setNotice({text: errorMessage(e), error:true});
    if (['TOKEN_EXPIRED','TOKEN_INVALID','401'].includes(errorCode(e))) expired.current?.();
  }, []);
  const reload = useCallback(async () => {
    if (busy.current) return;
    const id = ++seq.current;
    setLoading(true); setChecked(false); setNotice(null); publish(null);
    try {
      const p = await service.getProfile();
      if (!mounted.current || id !== seq.current) return;
      publish(p); setScreen(p.consent_required ? 'consent' : 'profile');
    } catch(e) {
      if (!mounted.current || id !== seq.current) return;
      showError(e);
    } finally {if (mounted.current && id === seq.current) setLoading(false);}
  }, [service, publish, showError]);
  useEffect(() => {
    mounted.current = true; void reload();
    const listener = AppState.addEventListener('change', state => {if (state === 'active') void reload();});
    return () => {mounted.current=false; seq.current++; listener.remove();};
  }, [reload]);
  const policy = profile ? getPolicy(profile.consent_version) : undefined;
  const allowed = canAcceptPolicy(profile, policy, mode);
  const accept = async () => {
    if (!profile || busy.current || !checked || !allowed) return;
    const version = profile.consent_version;
    const id = ++seq.current; busy.current=true; setSending(true); setNotice(null);
    let acceptError: unknown; let failed = false;
    try { await service.acceptConsent(version); }
    catch(e) {failed=true; acceptError=e;}
    try {
      // Do not unlock based on POST success alone. Refresh BE permissions.
      const p = await service.getProfile();
      if (!mounted.current || id !== seq.current) return;
      publish(p); setChecked(false);
      setScreen(p.consent_required ? 'consent' : 'profile');
      if (failed) showError(acceptError);
      else if (p.consent_required || p.consent_version !== version)
        setNotice({text:'Điều khoản đã thay đổi. Hãy kiểm tra phiên bản hiện hành.',error:true});
      else setNotice({text:'Đã ghi nhận đồng ý. Quyền sử dụng đã được cập nhật từ máy chủ.',error:false});
    } catch(e) {
      if (!mounted.current || id !== seq.current) return;
      publish(null); showError(e);
    } finally {
      busy.current=false;
      if (mounted.current && id === seq.current) setSending(false);
    }
  };
  const defer = () => {setChecked(false); setScreen('profile'); setNotice(null); onContinue?.();};
  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <Text style={styles.brand}>Smart Library</Text>
    <Text accessibilityRole="header" style={styles.title}>{screen==='consent' ? 'Đồng ý xử lý dữ liệu' : 'Hồ sơ của tôi'}</Text>
    {mode==='mock' && <View style={styles.demo}><Text style={styles.demoText}>DEMO · Dữ liệu giả lập, không gửi lên Backend</Text></View>}
    {notice && <View accessible accessibilityLiveRegion="polite" style={[styles.message, notice.error ? styles.errorMessage : styles.successMessage]}>
      <Text style={styles.messageText}>{notice.text}</Text></View>}
    {loading ? <ActivityIndicator accessibilityLabel="Đang tải hồ sơ" size="large" color="#145A52" /> :
      !profile ? <Button title="Tải lại hồ sơ" onPress={() => void reload()} /> :
      screen==='consent' ? <>
        <Text style={styles.muted}>Phiên bản hiện hành: {profile.consent_version}</Text>
        <View style={styles.card}>
          {policy && allowed ? <><Text style={styles.sectionTitle}>{policy.title}</Text>
            {policy.paragraphs.map((line,i) => <Text key={i} style={styles.body}>{line}</Text>)}</> :
            <Text style={styles.body}>Chưa có nội dung chính thức cho phiên bản này. Không thể gửi xác nhận.</Text>}
        </View>
        <Text style={styles.muted}>Nếu để sau, bạn vẫn xem hồ sơ được nhưng không được mượn sách hoặc gửi lệnh in mới.</Text>
        <Pressable accessibilityRole="checkbox" accessibilityState={{checked, disabled: !allowed || sending}}
          disabled={!allowed || sending} onPress={() => setChecked(v => !v)} style={styles.checkboxRow}>
          <View style={[styles.checkbox, checked && styles.checked]}>{checked && <Text style={styles.checkMark}>✓</Text>}</View>
          <Text style={styles.checkboxLabel}>Tôi đã đọc và đồng ý với nội dung của phiên bản hiện hành.</Text>
        </Pressable>
        <Button title={sending ? 'Đang ghi nhận…' : 'Tôi đồng ý'} disabled={!checked || !allowed || sending} onPress={() => void accept()} />
        <Button title="Để sau" secondary disabled={sending} onPress={defer} />
      </> : <>
        <View style={styles.card}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{profile.user.full_name.trim().split(/\s+/).slice(-2).map(s=>s[0]).join('').toUpperCase()}</Text></View>
          <Text style={styles.sectionTitle}>{profile.user.full_name}</Text>
          <Text style={styles.body}>{profile.user.email}</Text>
          <Text style={styles.muted}>Mã bạn đọc: {profile.user.student_code ?? 'Chưa có'}</Text>
          <Text style={styles.muted}>Trạng thái: {profile.user.status === 'ACTIVE' ? 'Hoạt động' : 'Bị giới hạn'}</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Quyền sử dụng dịch vụ</Text>
          <Permission label="Mượn sách" allowed={mayBorrow(profile)} />
          <Permission label="In ấn" allowed={mayPrint(profile)} />
          {profile.borrow_block_reasons.map(r=><Text key={r} style={styles.muted}>{reasons[r] ?? 'Có giới hạn từ máy chủ: ' + r}</Text>)}
        </View>
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Đồng ý xử lý dữ liệu</Text>
          <Text style={styles.body}>{profile.consent_required ? 'Chưa đồng ý' : 'Đã đồng ý phiên bản hiện hành'}</Text>
          <Text style={styles.muted}>Phiên bản: {profile.consent_version}</Text>
          {profile.consent_required && <Button title="Xem điều khoản" onPress={() => {setChecked(false); setScreen('consent');}} />}
        </View>
        <Button title="Tải lại hồ sơ" secondary onPress={() => void reload()} />
        {onContinue && <Button title="Về trang chính" secondary onPress={onContinue} />}
      </>}
  </ScrollView>;
}
const styles = StyleSheet.create({
  page:{ flexGrow:1, backgroundColor:'#F5F7F3', paddingHorizontal:20, paddingTop:24, paddingBottom:40, gap:16 },
  brand:{ color:'#145A52',fontSize:13,fontWeight:'700',letterSpacing:0.5 },
  title:{ color:'#152D29',fontSize:30,fontWeight:'700',lineHeight:36 },
  demo:{ backgroundColor:'#F9EDCE',borderRadius:10,padding:12 },
  demoText:{ fontSize:13,color:'#714910',fontWeight:'600' },
  card:{ backgroundColor:'#FFFFFF',borderRadius:16,padding:18,gap:10,borderWidth:1,borderColor:'#DCE5DF' },
  avatar:{ backgroundColor:'#DAEDE6',width:56,height:56,borderRadius:28,alignItems:'center',justifyContent:'center' },
  avatarText:{ color:'#145A52',fontWeight:'700',fontSize:20 },
  sectionTitle:{ color:'#152D29',fontSize:19,fontWeight:'700' },
  body:{ color:'#30453E',fontSize:16,lineHeight:24 },
  muted:{ color:'#50665C',fontSize:14,lineHeight:21 },
  permission:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,paddingVertical:8 },
  label:{fontSize:16,color:'#30453E',flexShrink:1},
  status:{fontSize:13,fontWeight:'700',flexShrink:1},
  ok:{color:'#14623F'}, warn:{color:'#985014'},
  checkboxRow:{ flexDirection:'row',alignItems:'flex-start',gap:12,paddingVertical:8 },
  checkbox:{width:24,height:24,borderWidth:2,borderColor:'#60776A',borderRadius:5,alignItems:'center',justifyContent:'center'},
  checked:{backgroundColor:'#145A52',borderColor:'#145A52'},
  checkMark:{color:'white',fontWeight:'700'},
  checkboxLabel:{flex:1,color:'#30453E',fontSize:15,lineHeight:22},
  button:{minHeight:48,paddingHorizontal:16,paddingVertical:13,justifyContent:'center',alignItems:'center',backgroundColor:'#145A52',borderRadius:12},
  buttonText:{color:'#FFFFFF',fontSize:16,fontWeight:'700',textAlign:'center'},
  secondary:{backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#BCCEC2'},
  secondaryText:{color:'#145A52'}, disabled:{opacity:.5}, pressed:{opacity:.8},
  message:{padding:12,borderRadius:10},errorMessage:{backgroundColor:'#FCE4DF'},successMessage:{backgroundColor:'#DDEFE2'},
  messageText:{fontSize:14,color:'#243F34',lineHeight:21},
});
