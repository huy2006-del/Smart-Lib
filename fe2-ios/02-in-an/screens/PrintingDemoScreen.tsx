import { useEffect, useState, type ReactNode } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { File as LocalFile } from 'expo-file-system';
import { PDFDocument } from 'pdf-lib';
import { View, Text, Pressable, ScrollView, StyleSheet, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type Status = 'DRAFT' | 'AWAITING_PAYMENT' | 'HELD' | 'RELEASED' | 'PRINTING' | 'COMPLETED' | 'CANCELLED';
const labels: Record<Status, string> = {
  DRAFT: 'Chưa tạo lệnh',
  AWAITING_PAYMENT: 'Chờ thanh toán',
  HELD: 'Sẵn sàng in',
  RELEASED: 'Đã nhả lệnh',
  PRINTING: 'Đang in',
  COMPLETED: 'In thành công',
  CANCELLED: 'Đã hủy lệnh',
};
type PrintFile = { name: string; uri: string; size: number; pages: number; previewUri?: string };
const MAX_BYTES = 20 * 1024 * 1024;
function Action({ children, onPress, disabled = false, secondary = false }: {
  children: ReactNode; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress}
    style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{children}</Text>
  </Pressable>;
}
function Choice({ text, selected, disabled, onPress }: {
  text: string; selected: boolean; disabled: boolean; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }}
    disabled={disabled} onPress={onPress} style={[styles.choice, selected && styles.selected, disabled && styles.disabled]}>
    <Text style={[styles.choiceText, selected && styles.selectedText]}>{text}</Text>
  </Pressable>;
}
export default function PrintingDemoScreen() {
  const [file, setFile] = useState<PrintFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [fileError, setFileError] = useState('');
  useEffect(() => {
    const url = file?.previewUri;
    return () => { if (url && Platform.OS === 'web') URL.revokeObjectURL(url); };
  }, [file?.previewUri]);
  const [copies, setCopies] = useState(1);
  const [paper, setPaper] = useState<'A4' | 'A3'>('A4');
  const [color, setColor] = useState(false);
  const [duplex, setDuplex] = useState(false);
  const [status, setStatus] = useState<Status>('DRAFT');
  const [message, setMessage] = useState('');
  const draft = status === 'DRAFT';
  const sheets = file ? (duplex ? Math.ceil(file.pages / 2) : file.pages) * copies : 0;
  const free = Math.min(sheets, 3);
  const billable = sheets - free;
  // Demo only. Prices are not production price rules; use BE quote in the real app.
  const perSheet = (color ? 1500 : 500) * (paper === 'A3' ? 2 : 1);
  const total = billable * perSheet;
  const money = (n: number) => n.toLocaleString('vi-VN') + ' đ';
  async function pickPdf() {
    if (!draft || loading) return;
    setFileError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf', multiple: false, copyToCacheDirectory: true, base64: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      setLoading(true);
      if (!asset || !/\.pdf$/i.test(asset.name)) throw new Error('Vui lòng chọn tệp có đuôi .pdf.');
      const local = Platform.OS === 'web' ? undefined : new LocalFile(asset.uri);
      const size = asset.size ?? asset.file?.size ?? local?.size ?? 0;
      if (size > MAX_BYTES) throw new Error('Tệp vượt quá giới hạn demo 20 MB.');
      const bytes = Platform.OS === 'web'
        ? await (asset.file ? asset.file.arrayBuffer() : fetch(asset.uri).then(r => r.arrayBuffer()))
        : await local!.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) throw new Error('Tệp trống hoặc vượt quá 20 MB.');
      const pdf = await PDFDocument.load(bytes);
      const pages = pdf.getPageCount();
      if (pages < 1) throw new Error('PDF không có trang.');
      const previewUri = Platform.OS === 'web'
        ? URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })) : undefined;
      setFile({ name: asset.name, size: bytes.byteLength, uri: asset.uri, pages, previewUri });
      setMessage('');
    } catch (error) {
      setFileError(error instanceof Error && /Vui lòng|giới hạn|Tệp trống|không có trang/.test(error.message)
        ? error.message : 'Không đọc được PDF. Tệp có thể hỏng hoặc được bảo vệ bằng mật khẩu.');
    } finally { setLoading(false); }
  }
  async function previewPdf() {
    if (!file) return;
    setFileError('');
    try {
      if (Platform.OS === 'web' && file.previewUri) {
        window.open(file.previewUri, '_blank', 'noopener,noreferrer');
      } else if (Platform.OS !== 'web') {
        await new LocalFile(file.uri).preview({ title: file.name });
      }
    } catch { setFileError('Không mở được xem trước PDF trên thiết bị này.'); }
  }
  function reset() {
    setFile(null); setFileError(''); setCopies(1); setPaper('A4'); setColor(false);
    setDuplex(false); setStatus('DRAFT'); setMessage('');
  }
  function createJob() {
    if (!file || !draft || loading) return;
    setStatus(total === 0 ? 'HELD' : 'AWAITING_PAYMENT');
    setMessage(total === 0 ? 'Lệnh miễn phí, có thể mô phỏng quét QR.' : 'Chờ xác nhận thanh toán từ BE (demo).');
  }
  return <SafeAreaView style={styles.root}>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>SMART LIBRARY / TV3</Text>
      <Text style={styles.title}>Tạo lệnh in</Text>
      <Text style={styles.note}>DEMO TUẦN 2 · PDF thật trên thiết bị; upload server, giá và lệnh in mô phỏng.</Text>

      <View style={styles.card}>
        <Text style={styles.heading}>Tài liệu PDF</Text>
        {file ? <View style={styles.file}>
          <Text style={styles.strong}>{file.name}</Text>
          <Text style={styles.muted}>{file.pages} trang • {(file.size / 1024).toFixed(1)} KB</Text>
          <Text style={styles.muted}>Đã chọn tệp cục bộ · Upload server mô phỏng</Text>
        </View> : <Text style={styles.muted}>Chưa chọn tài liệu. PDF tối đa 20 MB (demo).</Text>}
        <Action secondary disabled={!draft || loading} onPress={pickPdf}>
          {loading ? 'Đang đọc PDF...' : file ? 'Chọn PDF khác' : 'Chọn tài liệu PDF'}
        </Action>
        {file && <Action secondary disabled={loading} onPress={previewPdf}>Xem trước PDF</Action>}
        {fileError !== '' && <Text accessibilityLiveRegion="polite" style={{ color: '#B91C1C' }}>{fileError}</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>Tùy chọn in</Text>
        <Text style={styles.label}>Khổ giấy</Text>
        <View style={styles.row}><Choice text="A4" selected={paper === 'A4'} disabled={!draft} onPress={() => setPaper('A4')}/>
          <Choice text="A3" selected={paper === 'A3'} disabled={!draft} onPress={() => setPaper('A3')}/></View>
        <Text style={styles.label}>Màu sắc</Text>
        <View style={styles.row}><Choice text="Đen trắng" selected={!color} disabled={!draft} onPress={() => setColor(false)}/>
          <Choice text="In màu" selected={color} disabled={!draft} onPress={() => setColor(true)}/></View>
        <Text style={styles.label}>Mặt in</Text>
        <View style={styles.row}><Choice text="Một mặt" selected={!duplex} disabled={!draft} onPress={() => setDuplex(false)}/>
          <Choice text="Hai mặt" selected={duplex} disabled={!draft} onPress={() => setDuplex(true)}/></View>
        <Text style={styles.label}>Số bản</Text>
        <View style={styles.row}>
          <Choice text="−" selected={false} disabled={!draft || copies === 1} onPress={() => setCopies(c => Math.max(1, c - 1))}/>
          <Text style={styles.count}>{copies}</Text>
          <Choice text="+" selected={false} disabled={!draft || copies === 10} onPress={() => setCopies(c => Math.min(10, c + 1))}/>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>Báo giá mô phỏng</Text>
        <Text style={styles.line}>Tổng số tờ: {sheets}</Text>
        <Text style={styles.line}>Tờ miễn phí: {free}</Text>
        <Text style={styles.line}>Tờ tính tiền: {billable}</Text>
        <Text style={styles.line}>Đơn giá mock: {money(perSheet)}/tờ</Text>
        <Text style={styles.total}>{money(total)}</Text>
        <Text style={styles.muted}>Đơn giá minh họa; giá thật do Backend cung cấp.</Text>
        <Action disabled={!file || !draft || loading} onPress={createJob}>Tạo lệnh in</Action>
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>Trạng thái lệnh</Text>
        <View style={styles.status}>
          <Text style={styles.statusText}>{labels[status]}</Text>
          <Text style={styles.muted}>{status}{!draft ? ' · DEMO-001' : ''}</Text>
        </View>
        {message !== '' && <Text accessibilityLiveRegion="polite" style={styles.line}>{message}</Text>}
        {status === 'AWAITING_PAYMENT' && <>
          <Text style={styles.muted}>Giao diện thanh toán thuộc TV4. Nút dưới chỉ mô phỏng kết quả BE xác nhận.</Text>
          <Action onPress={() => { setStatus('HELD'); setMessage('Giả lập BE: thanh toán thành công.'); }}>Mô phỏng BE xác nhận đã trả</Action>
        </>}
        {status === 'HELD' && <>
          <Action onPress={() => {setStatus('RELEASED');setMessage('QR mẫu SLP1.DEMO-01 hợp lệ.');}}>Mô phỏng quét QR máy in</Action>
          <Action secondary onPress={() => setMessage('PRINTER_QR_INVALID: mã máy không hợp lệ. Lệnh vẫn chờ in.')}>Thử QR không hợp lệ</Action>
        </>}
        {(status === 'HELD' || status === 'AWAITING_PAYMENT') &&
          <Action secondary onPress={() => {setStatus('CANCELLED');setMessage('Lệnh hủy mô phỏng; chưa thực hiện hoàn tiền thật.');}}>Hủy lệnh (demo)</Action>}
        {status === 'RELEASED' && <Action onPress={() => {setStatus('PRINTING');setMessage('Giả lập máy bắt đầu in.');}}>Mô phỏng bắt đầu in</Action>}
        {status === 'PRINTING' && <Action onPress={() => {setStatus('COMPLETED');setMessage('Giả lập máy in hoàn thành.');}}>Mô phỏng in xong</Action>}
        {status !== 'DRAFT' && <Action secondary onPress={reset}>Đặt lại demo</Action>}
      </View>
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F1F6F3' },
  content: { padding: 20, gap: 14, width: '100%', maxWidth: 640, alignSelf: 'center', paddingBottom: 32 },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 1, color: '#42665D' },
  title: { fontSize: 30, fontWeight: '800', color: '#153B35' },
  note: { fontSize: 13, color: '#53655F', lineHeight: 20 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, gap: 12, borderWidth: 1, borderColor: '#D9E4DF' },
  heading: { fontSize: 18, fontWeight: '700', color: '#153B35' },
  strong: { fontSize: 16, fontWeight: '700', color: '#193F37' },
  file: { backgroundColor: '#EBF5EF', padding: 14, borderRadius: 10, gap: 4 },
  muted: { fontSize: 13, color: '#53655F', lineHeight: 19 },
  label: { fontSize: 14, fontWeight: '600', color: '#334D46' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  choice: { borderRadius: 9, borderWidth: 1, borderColor: '#C8D7D0', paddingVertical: 10, paddingHorizontal: 15 },
  selected: { backgroundColor: '#DDF0E8', borderColor: '#39846F' },
  choiceText: { color: '#334D46', fontWeight: '600' },
  selectedText: { color: '#125C49' },
  count: { color: '#153B35', fontSize: 18, fontWeight: '700', paddingHorizontal: 12 },
  line: { fontSize: 15, lineHeight: 21, color: '#263F39' },
  total: { fontSize: 27, color: '#145E48', fontWeight: '800' },
  button: { backgroundColor: '#176B55', borderRadius: 11, padding: 14, alignItems: 'center' },
  secondary: { backgroundColor: '#E5F2EB', borderWidth: 1, borderColor: '#BFD8CD' },
  buttonText: { fontSize: 15, fontWeight: '700', color: '#FFF', textAlign: 'center' },
  secondaryText: { color: '#145E48' },
  disabled: { opacity: 0.45 },
  status: { backgroundColor: '#E9F4EE', padding: 12, borderRadius: 10, gap: 4 },
  statusText: { fontWeight: '800', color: '#145E48', fontSize: 17 },
});
