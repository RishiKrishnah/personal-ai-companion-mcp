import { useState } from 'react';
import { useColorScheme } from 'react-native';
import { Alert, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { scheduleReminderAlerts } from '../lib/reminder-notifications';

export default function NewReminderScreen() {
  const navigation = useNavigation<any>();
  const scheme = useColorScheme();
  const dark = scheme === 'dark';
  const colors = dark ? { bg: '#0d1422', text: '#eef3ff', muted: '#a0aec5', border: '#2b3a52', card: '#172235', accent: '#8aa8ff' } : { bg: '#f4f6fb', text: '#172033', muted: '#65718a', border: '#dce2ed', card: '#ffffff', accent: '#315fce' };
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!title.trim() || !due.trim()) return Alert.alert('Missing details', 'Enter a title and date/time.');
    const parsed = new Date(due.trim().replace(' ', 'T'));
    if (Number.isNaN(parsed.getTime())) return Alert.alert('Invalid date', 'Use a date/time such as 2026-12-05 21:30.');
    if (parsed.getTime() <= Date.now()) return Alert.alert('Invalid date', 'Choose a future date and time.');
    setBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return Alert.alert('Sign in required', 'Please sign in again.');
      const { data, error } = await supabase.from('reminders').insert({
        user_id: user.id, title: title.trim(), notes: notes.trim(), due_at: parsed.toISOString(), status: 'pending',
      }).select('id,title,due_at,status').single();
      if (error) return Alert.alert('Could not save reminder', error.message);
      await scheduleReminderAlerts(data);
      Alert.alert('Saved', 'Your reminder is synced and its deadline alerts are scheduled.');
      navigation.goBack();
    } catch (error) {
      Alert.alert('Could not save reminder', error instanceof Error ? error.message : 'Unexpected error.');
    } finally { setBusy(false); }
  }

  return <SafeAreaView style={[st.safe, { backgroundColor: colors.bg }]}><View style={st.container}>
    <Pressable onPress={() => navigation.goBack()}><Text style={[st.back, { color: colors.accent }]}>‹ Back</Text></Pressable>
    <Text style={[st.heading, { color: colors.text }]}>New reminder</Text>
    <Text style={[st.label, { color: colors.text }]}>What should I remind you about?</Text>
    <TextInput value={title} onChangeText={setTitle} placeholder="e.g. Submit project report" placeholderTextColor={colors.muted} style={[st.input, { color: colors.text, backgroundColor: colors.card, borderColor: colors.border }]} />
    <Text style={[st.label, { color: colors.text }]}>Date and time (local device time)</Text>
    <TextInput value={due} onChangeText={setDue} placeholder="2026-12-05 21:30" placeholderTextColor={colors.muted} style={[st.input, { color: colors.text, backgroundColor: colors.card, borderColor: colors.border }]} />
    <Text style={[st.hint, { color: colors.muted }]}>First alert: 15 minutes before. Repeat every 5 minutes until 1 hour after the deadline if still pending.</Text>
    <Text style={[st.label, { color: colors.text }]}>Notes (optional)</Text>
    <TextInput value={notes} onChangeText={setNotes} placeholder="Add details" placeholderTextColor={colors.muted} multiline style={[st.input, st.notes, { color: colors.text, backgroundColor: colors.card, borderColor: colors.border }]} />
    <Pressable disabled={busy} onPress={save} style={[st.save, { backgroundColor: colors.accent, opacity: busy ? 0.6 : 1 }]}><Text style={st.saveText}>{busy ? 'Saving…' : 'Save reminder'}</Text></Pressable>
  </View></SafeAreaView>;
}
const st = StyleSheet.create({
  safe: { flex: 1 }, container: { padding: 22, gap: 13 }, back: { fontWeight: '700', fontSize: 16, marginBottom: 10 },
  heading: { fontSize: 28, fontWeight: '800', marginBottom: 8 }, label: { fontSize: 14, fontWeight: '700', color: '#25324a' },
  input: { borderWidth: 1, borderRadius: 11, padding: 13, fontSize: 15 }, hint: { fontSize: 12, lineHeight: 18 },
  notes: { minHeight: 90, textAlignVertical: 'top' }, save: { borderRadius: 11, padding: 15, alignItems: 'center', marginTop: 12 },
  saveText: { color: '#fff', fontWeight: '700' },
});
