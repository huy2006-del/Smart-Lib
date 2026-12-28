/** Copy into the group's Expo Router app/ folder after TV5 agrees.
 * If routes live in src/app, use ../../03-vi-tai-khoan/... instead.
 * This route is only for demo: do not ship it in production.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ProfileConsentScreen } from '../../03-vi-tai-khoan/screens/ProfileConsentScreen';
import { createMockProfileConsent, DEMO_POLICIES } from '../../03-vi-tai-khoan/services/profileConsent';
const mock = createMockProfileConsent();
const getPolicy = (v: string) => DEMO_POLICIES[v];
export default function UC02Demo() {
  const [revision,setRevision]=useState(0);
  return <View style={s.root}>
    <View style={s.toolbar}>
      <Pressable accessibilityRole="button" style={s.button} onPress={()=>{mock.reset();setRevision(r=>r+1);}}><Text style={s.text}>Đặt lại demo</Text></Pressable>
      <Pressable accessibilityRole="button" style={s.button} onPress={()=>{mock.setVersion('DEMO-2');setRevision(r=>r+1);}}><Text style={s.text}>Đổi phiên bản</Text></Pressable>
    </View>
    <ProfileConsentScreen key={revision} service={mock.service} mode="mock" getPolicy={getPolicy} />
  </View>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:'#F5F7F3'},toolbar:{flexDirection:'row',padding:12,gap:10},
  button:{flex:1,alignItems:'center',borderRadius:8,borderWidth:1,borderColor:'#B6C8BC',padding:10},text:{fontSize:13,color:'#145A52',fontWeight:'600'}});
