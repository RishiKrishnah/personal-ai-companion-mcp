import { useState } from 'react';
import { Alert, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { supabase } from '../lib/supabase';

export default function NewReminderScreen() {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!title.trim() || !due.trim()) return Alert.alert('Missing details', 'Enter a title and date/time.');
    const parsed = new Date(due.trim().replace(' ', 'T'));
    if (Number.isNaN(parsed.getTime())) return Alert.alert('Invalid date', 'Use a date/time such as 2026-12-05 21:30.');
    setBusy(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setBusy(false); return Alert.alert('Sign in required', 'Please sign in again.'); }
    const { error } = await supabase.from('reminders').insert({
      user_id: user.id, title: title.trim(), notes: notes.trim(), due_at: parsed.toISOString(), status: 'pending'
    });
    setBusy(false);
    if (error) Alert.alert('Could not save reminder', error.message);
    else { Alert.alert('Saved', 'Your reminder is now synced.'); router.back(); }
  }

  return <SafeAreaView style={st.safe}><View style={st.container}>
    <Pressable onPress={() => router.back()}><Text style={st.back}>‹ Back</Text></Pressable>
    <Text style={st.heading}>New reminder</Text>
    <Text style={st.label}>What should I remind you about?</Text>
    <TextInput value={title} onChangeText={setTitle} placeholder="e.g. Submit project report" style={st.input} />
    <Text style={st.label}>Date and time (local device time)</Text>
    <TextInput value={due} onChangeText={setDue} placeholder="2026-12-05 21:30" style={st.input} />
    <Text style={st.hint}>Enter a date and time in your phone's local timezone.</Text>
    <Text style={st.label}>Notes (optional)</Text>
    <TextInput value={notes} onChangeText={setNotes} placeholder="Add details" multiline style={[st.input, st.notes]} />
    <Pressable disabled={busy} onPress={save} style={st.save}><Text style={st.saveText}>{busy ? 'Saving…' : 'Save reminder'}</Text></Pressable>
  </View></SafeAreaView>;
}
const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f4f6fb' }, container: { padding: 22, gap: 13 },
  back: { color: '#315fce', fontWeight: '700', fontSize: 16, marginBottom: 10 },
  heading: { fontSize: 28, fontWeight: '800', color: '#172033', marginBottom: 8 },
  label: { fontSize: 14, fontWeight: '700', color: '#25324a' },
  input: { borderWidth: 1, borderColor: '#dce2ed', backgroundColor: '#fff', borderRadius: 11, padding: 13, fontSize: 15 },
  hint: { fontSize: 12, color: '#65718a' }, notes: { minHeight: 90, textAlignVertical: 'top' },
  save: { backgroundColor: '#315fce', borderRadius: 11, padding: 15, alignItems: 'center', marginTop: 12 },
  saveText: { color: '#fff', fontWeight: '700' },
});
