import { useEffect, useState } from 'react';
import { Alert, ActivityIndicator, Appearance, AppState, Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { initializeReminderNotifications, syncReminderAlerts } from '../lib/reminder-notifications';
import { registerPushDevice, subscribeToFcmTokenRefresh } from '../lib/push-registration';
import { getVoicePreferences, saveVoicePreferences, type VoicePreferences } from '../lib/voice-calls';

type Reminder = { id: string; title: string; notes: string; due_at: string; status: string };

export default function HomeScreen() {
  const navigation = useNavigation<any>();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [busy, setBusy] = useState(false);
  const [voicePreferences, setVoicePreferences] = useState<VoicePreferences | null>(null);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [theme, setTheme] = useState<'system' | 'light' | 'dark'>('system');
  const system = Appearance.getColorScheme() || 'light';
  const dark = theme === 'dark' || (theme === 'system' && system === 'dark');
  const c = dark ? palette.dark : palette.light;

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) Alert.alert(error.message);
      setSession(data.session);
      setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  async function loadReminders() {
    const { data, error } = await supabase.from('reminders')
      .select('id,title,notes,due_at,status').order('due_at', { ascending: true });
    if (error) { Alert.alert(error.message); return; }
    const next = (data || []) as Reminder[];
    setReminders(next);
    await syncReminderAlerts(next);
  }

  useEffect(() => {
    if (!session) return;
    const unsubscribe = subscribeToFcmTokenRefresh();
    return unsubscribe;
  }, [session]);

  useEffect(() => {
    if (!session) { setReminders([]); return; }
    void (async () => {
      await initializeReminderNotifications();
      // Register the FCM token regardless of notification display permission.
      await registerPushDevice();
      
      await loadReminders();
      try {
        const result = await getVoicePreferences();
        setVoicePreferences(result.item);
      } catch (error) {
        console.warn('Unable to load voice-call preferences:', error);
      }
    })();
  }, [session]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !session) return;
      void (async () => {
        // Users may grant notification permission in Android Settings after
        // initially denying it. Re-check permission and register the FCM token
        // whenever the app returns to the foreground.
        await initializeReminderNotifications();
        // Token registration is independent of notification display permission.
        await registerPushDevice();
        await loadReminders();
      })().catch((error) => {
        console.warn('Notification refresh failed after app resume:', error);
      });
    });
    return () => sub.remove();
  }, [session]);

  async function toggleVoiceCalls(enabled: boolean) {
    if (!voicePreferences || voiceBusy) return;
    setVoiceBusy(true);
    const next = { ...voicePreferences, enabled };
    try {
      const result = await saveVoicePreferences(next);
      setVoicePreferences(result.item);
    } catch (error) {
      Alert.alert(error instanceof Error ? error.message : 'Unable to update voice-call preferences.');
    } finally {
      setVoiceBusy(false);
    }
  }

  async function authenticate() {
    if (!email.trim() || !password) { Alert.alert('Enter your email and password.'); return; }
    setBusy(true);
    try {
      const result = authMode === 'signin'
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({ email: email.trim(), password });
      if (result.error) Alert.alert(result.error.message);
      else if (authMode === 'signup' && !result.data.session) Alert.alert('Check your email to confirm your account, then sign in.');
    } catch (error) {
      Alert.alert(error instanceof Error ? error.message : 'Authentication failed.');
    } finally { setBusy(false); }
  }

  async function completeReminder(id: string) {
    const { error } = await supabase.from('reminders')
      .update({ status: 'completed', completed_at: new Date().toISOString() }).eq('id', id);
    if (error) Alert.alert(error.message);
    else await loadReminders();
  }

  if (loading) return <SafeAreaView style={[s.center, { backgroundColor: c.bg }]}><ActivityIndicator size="large" color={c.accent} /></SafeAreaView>;

  return <SafeAreaView style={[s.safe, { backgroundColor: c.bg }]}>
    <ScrollView contentContainerStyle={s.container}>
      <View style={s.header}>
        <View><Text style={[s.eyebrow, { color: c.muted }]}>PERSONAL AI</Text><Text style={[s.heading, { color: c.text }]}>Your Companion</Text></View>
        <Pressable onPress={() => setTheme(theme === 'system' ? 'dark' : theme === 'dark' ? 'light' : 'system')} style={[s.theme, { backgroundColor: c.card }]}>
          <Text style={{ color: c.text }}>{theme === 'system' ? 'System' : theme === 'dark' ? 'Dark' : 'Light'}</Text>
        </Pressable>
      </View>
      {!session ? <View style={[s.card, { backgroundColor: c.card }]}>
        <Text style={[s.cardTitle, { color: c.text }]}>{authMode === 'signin' ? 'Welcome back' : 'Create your account'}</Text>
        <Text style={[s.muted, { color: c.muted }]}>Sign in with the same Supabase account used by your companion.</Text>
        <TextInput autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="Email" placeholderTextColor={c.muted} value={email} onChangeText={setEmail} style={[s.input, { color: c.text, borderColor: c.border }]} />
        <TextInput secureTextEntry placeholder="Password" placeholderTextColor={c.muted} value={password} onChangeText={setPassword} style={[s.input, { color: c.text, borderColor: c.border }]} />
        <Pressable disabled={busy || !email.trim() || !password} onPress={authenticate} style={[s.primary, { backgroundColor: c.accent, opacity: busy ? 0.6 : 1 }]}><Text style={s.primaryText}>{busy ? 'Please wait…' : authMode === 'signin' ? 'Sign in' : 'Create account'}</Text></Pressable>
        <Pressable onPress={() => setAuthMode(authMode === 'signin' ? 'signup' : 'signin')}><Text style={[s.link, { color: c.accent }]}>{authMode === 'signin' ? 'New here? Create an account' : 'Already have an account? Sign in'}</Text></Pressable>
      </View> : <>
        <View style={[s.card, { backgroundColor: c.card }]}>
          <Text style={[s.muted, { color: c.muted }]}>SIGNED IN AS</Text><Text style={[s.cardTitle, { color: c.text }]}>{session.user.email}</Text>
          <View style={s.actions}>
            <Pressable onPress={() => navigation.navigate('NewReminder')} style={[s.primary, { backgroundColor: c.accent, flex: 1 }]}><Text style={s.primaryText}>+ New reminder</Text></Pressable>
            <Pressable onPress={loadReminders} style={[s.secondary, { borderColor: c.border }]}><Text style={{ color: c.text }}>Refresh</Text></Pressable>
          </View>
        </View>
        <View style={[s.card, { backgroundColor: c.card }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={[s.cardTitle, { color: c.text }]}>Voice reminder calls</Text>
              <Text style={[s.muted, { color: c.muted }]}>Allow your companion to call inside this app when a reminder becomes due. No phone number or carrier call is used.</Text>
            </View>
            <Switch
              value={voicePreferences?.enabled ?? false}
              disabled={!voicePreferences || voiceBusy}
              onValueChange={(value) => void toggleVoiceCalls(value)}
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          <Text style={[s.muted, { color: c.muted }]}>
            {voicePreferences?.enabled ? 'Enabled. Quiet hours and daily call limits are enforced by the server.' : 'Off by default. Turn this on only if you want in-app reminder calls.'}
          </Text>
        </View>
        <View style={s.sectionHead}><Text style={[s.sectionTitle, { color: c.text }]}>Reminders</Text><Text style={{ color: c.muted }}>{reminders.filter(r => r.status === 'pending').length} pending</Text></View>
        {reminders.length === 0 ? <View style={[s.card, { backgroundColor: c.card }]}><Text style={{ color: c.muted }}>No reminders yet. Add one to get started.</Text></View> : reminders.map(item => (
          <View key={item.id} style={[s.reminder, { backgroundColor: c.card, borderColor: c.border }]}>
            <View style={{ flex: 1 }}><Text style={[s.reminderTitle, { color: c.text }]}>{item.title}</Text><Text style={[s.muted, { color: c.muted }]}>{new Date(item.due_at).toLocaleString()}</Text>{!!item.notes && <Text style={[s.muted, { color: c.muted }]}>{item.notes}</Text>}<Text style={{ color: c.muted, marginTop: 5 }}>{item.status}</Text></View>
            {item.status === 'pending' && <Pressable onPress={() => completeReminder(item.id)} style={[s.done, { borderColor: c.accent }]}><Text style={{ color: c.accent }}>Done</Text></Pressable>}
          </View>
        ))}
        <Pressable onPress={() => void supabase.auth.signOut()}><Text style={[s.link, { color: c.accent }]}>Sign out</Text></Pressable>
      </>}
      <Text style={[s.footer, { color: c.muted }]}>Alerts start 15 minutes before the deadline and repeat every 5 minutes for up to 1 hour after it.</Text>
    </ScrollView>
  </SafeAreaView>;
}

const palette = {
  light: { bg: '#f4f6fb', card: '#ffffff', text: '#172033', muted: '#65718a', border: '#dce2ed', accent: '#315fce' },
  dark: { bg: '#0d1422', card: '#172235', text: '#eef3ff', muted: '#a0aec5', border: '#2b3a52', accent: '#8aa8ff' },
};
const s = StyleSheet.create({
  safe: { flex: 1 }, container: { padding: 22, paddingTop: 28, paddingBottom: 48, gap: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  eyebrow: { fontSize: 11, letterSpacing: 2, fontWeight: '700' }, heading: { fontSize: 29, fontWeight: '800', marginTop: 4 },
  theme: { paddingVertical: 9, paddingHorizontal: 13, borderRadius: 20 },
  card: { borderRadius: 18, padding: 18, gap: 12 }, cardTitle: { fontSize: 19, fontWeight: '700' }, muted: { fontSize: 13, lineHeight: 19 },
  input: { borderWidth: 1, borderRadius: 11, padding: 13, fontSize: 15 },
  primary: { paddingVertical: 13, paddingHorizontal: 16, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontWeight: '700' }, link: { textAlign: 'center', padding: 10, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 }, secondary: { padding: 12, borderWidth: 1, borderRadius: 11 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  sectionTitle: { fontSize: 20, fontWeight: '800' }, reminder: { borderWidth: 1, borderRadius: 15, padding: 15, flexDirection: 'row', alignItems: 'center', gap: 10 },
  reminderTitle: { fontSize: 16, fontWeight: '700', marginBottom: 4 }, done: { borderWidth: 1, borderRadius: 10, padding: 9 },
  footer: { textAlign: 'center', fontSize: 12, marginTop: 10 },
});
