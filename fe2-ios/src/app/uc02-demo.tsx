/** Copy into the group's Expo Router app/ folder after TV5 agrees.
 * If routes live in src/app, use ../../03-vi-tai-khoan/... instead.
 * This route is only for demo: do not ship it in production.
 */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProfileConsentScreen } from '../../03-vi-tai-khoan/screens/ProfileConsentScreen';
import { createMockProfileConsent, DEMO_POLICIES } from '../../03-vi-tai-khoan/services/profileConsent';
const mock = createMockProfileConsent();
const getPolicy = (v: string) => DEMO_POLICIES[v];
export default function UC02Demo() {
  const [revision,setRevision]=useState(0);
  return <View style={s.root}>
    <SafeAreaView style={{flexShrink:0, minWidth:0, width:'100%'}} edges={['top', 'left', 'right']}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.toolbar}>
      <Pressable accessibilityRole="button" style={s.button} onPress={()=>{mock.reset();setRevision(r=>r+1);}}><Text style={s.text}>Đặt lại demo</Text></Pressable>
      <Pressable accessibilityRole="button" style={s.button} onPress={()=>{mock.setVersion('DEMO-2');setRevision(r=>r+1);}}><Text style={s.text}>Đổi phiên bản</Text></Pressable>
      <Pressable accessibilityRole="button" style={s.button} onPress={()=>{mock.failNext();setRevision(r=>r+1);}}><Text style={s.text}>Mất mạng 1 lần</Text></Pressable>
      <Pressable accessibilityRole="button" style={s.button} onPress={()=>{mock.setOverdue(true);setRevision(r=>r+1);}}><Text style={s.text}>Sách quá hạn</Text></Pressable>
      <Pressable accessibilityRole="button" style={s.button} onPress={()=>{mock.setSessionExpired(true);setRevision(r=>r+1);}}><Text style={s.text}>Hết phiên</Text></Pressable>
    </ScrollView></SafeAreaView>
    <ProfileConsentScreen safeAreaTop={false} key={revision} service={mock.service} mode="mock" getPolicy={getPolicy} />
  </View>;
}
const s=StyleSheet.create({root:{flex:1,minWidth:0,width:'100%',backgroundColor:'#F6F4EF'},toolbar:{flexDirection:'row',padding:12,gap:10},
  button:{minHeight:44,alignItems:'center',borderRadius:8,borderWidth:1,borderColor:'#B6C8BC',padding:10},text:{fontSize:13,color:'#1E3A5F',fontWeight:'600'}});
