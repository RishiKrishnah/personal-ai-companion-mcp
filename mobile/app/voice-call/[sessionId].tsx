import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { AudioManager, AudioRecorder } from 'react-native-audio-api';
import {
  endVoiceCall,
  getGeminiLiveCredential,
  getVoiceSessions,
  respondToVoiceCall,
  type VoiceCallSession
} from '../../lib/voice-calls';
import type { GeminiLiveConnection as GeminiLiveConnectionType } from '../../lib/gemini-live-audio';

export default function VoiceCallScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { sessionId, callAction } = route.params as { sessionId: string; callAction?: string };
  const [call, setCall] = useState<VoiceCallSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [ending, setEnding] = useState(false);
  const [status, setStatus] = useState('Preparing your call…');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState('');
  const [autoConnectRequested, setAutoConnectRequested] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(0.4);
  const [pitchCents, setPitchCents] = useState(-1000);
  const connectionRef = useRef<GeminiLiveConnectionType | null>(null);
  const mountedRef = useRef(true);
  const [voiceName, setVoiceName] = useState('Aoede');
  // Keep the selector focused on five supported Gemini Live voices.
  // Their native Gemini timbres are distinct; the audio layer adds a separate pitch profile.
  const voiceOptions = [
    { name: 'Aoede', style: 'Breezy · natural' },
    { name: 'Kore', style: 'Firm · clear' },
    { name: 'Puck', style: 'Upbeat · energetic' },
    { name: 'Charon', style: 'Informative · measured' },
    { name: 'Fenrir', style: 'Excitable · lively' }
  ];
  const audioRecorderRef = useRef(new AudioRecorder({
    androidInputPreset: 'voiceCommunication',
    iosVoiceProcessing: true,
  }));

  useEffect(() => {
    const recorder = audioRecorderRef.current;
    recorder.onAudioReady(
      { sampleRate: 16000, bufferLength: 1600, channelCount: 1 },
      ({ buffer, numFrames }) => {
        const samples = buffer.getChannelData(0);
        const pcm = new Int16Array(numFrames);
        for (let i = 0; i < numFrames; i += 1) {
          const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
          pcm[i] = sample < 0 ? sample * 32768 : sample * 32767;
        }
        connectionRef.current?.sendMicrophoneBuffer(pcm.buffer, 16000);
      }
    );
    return () => {
      recorder.clearOnAudioReady();
      if (recorder.isRecording()) {
        void recorder.stop().then(() => AudioManager.setAudioSessionActivity(false));
      }
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    getVoiceSessions()
      .then(async ({ items }) => {
        if (!mountedRef.current) return;
        const incomingCall = items.find((item) => item.id === sessionId) || null;
        if (!incomingCall) {
          setCall(null);
          return;
        }
        if (callAction === 'decline') {
          await respondToVoiceCall(sessionId, 'declined');
          navigation.replace('Home');
          return;
        }
        if (callAction === 'accept') {
          await respondToVoiceCall(sessionId, 'accepted');
          setCall(incomingCall);
          setAutoConnectRequested(true);
          return;
        }
        setCall(incomingCall);
      })
      .catch((e) => { if (mountedRef.current) setError(e instanceof Error ? e.message : 'Unable to process this incoming call.'); })
      .finally(() => { if (mountedRef.current) setLoading(false); });
    return () => {
      mountedRef.current = false;
      if (audioRecorderRef.current.isRecording()) void audioRecorderRef.current.stop();
      void AudioManager.setAudioSessionActivity(false);
      void connectionRef.current?.close();
      connectionRef.current = null;
    };
  }, [sessionId]);

  function changePlaybackSpeed(speed: number) {
    const clampedSpeed = Math.max(0.2, Math.min(0.6, Math.round(speed * 10) / 10));
    setPlaybackSpeed(clampedSpeed);
    connectionRef.current?.setPlaybackSpeed(clampedSpeed);
  }

  function changePitch(cents: number) {
    const clampedCents = Math.max(-1500, Math.min(-1000, Math.round(cents / 100) * 100));
    setPitchCents(clampedCents);
    connectionRef.current?.setPitchCents(clampedCents);
  }

  async function connectAudio() {
    const { GeminiLiveConnection } = await import('../../lib/gemini-live-audio');
    if (!sessionId || connecting || connected) return;
    setConnecting(true);
    setError('');
    try {
      const permission = await AudioManager.requestRecordingPermissions();
      if (permission !== 'Granted') throw new Error('Microphone permission is required for a voice call.');
      await AudioManager.setAudioSessionActivity(true);
      const credential = await getGeminiLiveCredential(sessionId, voiceName);
      const connection = new GeminiLiveConnection({
        onStatus: (nextStatus, detail) => {
          if (!mountedRef.current) return;
          setStatus(detail || nextStatus);
          if (nextStatus === 'error') setError(detail || 'Audio connection failed.');
        },
        onText: (text) => {
          if (mountedRef.current) setTranscript((current) => (current + ' ' + text).trim().slice(-1200));
        },
        onReady: () => {
          if (mountedRef.current) {
            setConnected(true);
            setConnecting(false);
            void audioRecorderRef.current.start().then((result) => {
              if (result.status === 'error') setError(result.message || 'Unable to start microphone capture.');
            }).catch((e) => setError(e instanceof Error ? e.message : 'Unable to start microphone capture.'));
          }
        }
      });
      connection.setPlaybackSpeed(playbackSpeed);
      connection.setPitchCents(pitchCents);
      connectionRef.current = connection;
      await connection.connect(credential);
    } catch (e) {
      await AudioManager.setAudioSessionActivity(false);
      await connectionRef.current?.close();
      connectionRef.current = null;
      setConnecting(false);
      setError(e instanceof Error ? e.message : 'Unable to connect to Gemini Live.');
    }
  }

  useEffect(() => {
    if (!autoConnectRequested || !call || loading) return;
    setAutoConnectRequested(false);
    void connectAudio();
  }, [autoConnectRequested, call, loading]);

  async function hangUp() {
    if (!sessionId || ending) return;
    setEnding(true);
    setStatus('Ending call…');
    try {
      if (audioRecorderRef.current.isRecording()) await audioRecorderRef.current.stop();
      await AudioManager.setAudioSessionActivity(false);
      await connectionRef.current?.close();
      connectionRef.current = null;
      await endVoiceCall(sessionId);
      navigation.replace('Home');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to end the call.');
      setEnding(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.brand}>PERSONAL AI COMPANION</Text>
        <View style={styles.avatar}><Text style={styles.avatarText}>AI</Text></View>
        <Text style={styles.title}>{call?.title || 'Reminder call'}</Text>
        <Text style={styles.subtitle}>{loading ? 'Loading call…' : call ? status : 'Call session unavailable'}</Text>
        {(loading || connecting) && <ActivityIndicator color="#9db7ff" style={{ marginTop: 18 }} />}
        {!loading && call && (
          <View style={styles.notice}>
            <Text style={styles.noticeTitle}>{connected ? 'Gemini Live connected' : 'Private in-app voice call'}</Text>
            <Text style={styles.noticeText}>
              {connected
                ? 'Your microphone is streaming to Gemini Live. Speak naturally. The assistant is configured to finish speaking without being cut off by microphone activity.'
                : 'Connect to start a live audio session. Microphone access is requested only when you tap Connect.'}
            </Text>
            {!!transcript && <Text style={styles.transcript}>{transcript}</Text>}
          </View>
        )}
        {!connected && !loading && call && (
          <View style={styles.voicePanel}>
            <Text style={styles.speedTitle}>Choose AI voice</Text>
            <Text style={styles.speedValue}>Selected: {voiceName}</Text>
            <Text style={styles.speedHint}>
              {voiceOptions.find((voice) => voice.name === voiceName)?.style || 'Gemini voice'}
              {' · '}Voice and pitch are applied when you connect.
            </Text>
            <ScrollView style={styles.voiceList} nestedScrollEnabled>
              <View style={styles.speedPresets}>
                {voiceOptions.map((voice) => (
                  <Pressable
                    key={voice.name}
                    accessibilityRole="radio"
                    accessibilityLabel={voice.name + ' Gemini voice, ' + voice.style}
                    accessibilityState={{ checked: voiceName === voice.name, selected: voiceName === voice.name }}
                    onPress={() => setVoiceName(voice.name)}
                    style={[styles.voicePreset, voiceName === voice.name && styles.speedPresetActive]}
                  >
                    <Text style={[styles.speedPresetText, voiceName === voice.name && styles.speedPresetTextActive]}>
                      {voiceName === voice.name ? '✓  ' : ''}{voice.name} — {voice.style}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
        )}
        {connected && (
          <>
          <View style={styles.speedPanel}>
            <Text style={styles.speedTitle}>AI speech speed</Text>
            <Text style={styles.speedValue}>{playbackSpeed.toFixed(1)}×</Text>
            <View style={styles.speedControls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease speech speed"
                onPress={() => changePlaybackSpeed(playbackSpeed - 0.1)}
                disabled={playbackSpeed <= 0.2}
                style={[styles.speedAdjustButton, playbackSpeed <= 0.2 && styles.speedAdjustButtonDisabled]}
              >
                <Text style={styles.speedAdjustText}>−</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase speech speed"
                onPress={() => changePlaybackSpeed(playbackSpeed + 0.1)}
                disabled={playbackSpeed >= 0.6}
                style={[styles.speedAdjustButton, playbackSpeed >= 0.6 && styles.speedAdjustButtonDisabled]}
              >
                <Text style={styles.speedAdjustText}>+</Text>
              </Pressable>
            </View>
            <View style={styles.speedPresets}>
              {[0.2, 0.3, 0.4, 0.5, 0.6].map((speed) => (
                <Pressable
                  key={speed}
                  accessibilityRole="button"
                  accessibilityLabel={"Set speech speed to " + speed + " times"}
                  accessibilityState={{ selected: playbackSpeed === speed }}
                  onPress={() => changePlaybackSpeed(speed)}
                  style={[styles.speedPreset, playbackSpeed === speed && styles.speedPresetActive]}
                >
                  <Text style={[styles.speedPresetText, playbackSpeed === speed && styles.speedPresetTextActive]}>
                    {speed.toFixed(1)}×
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.speedHint}>Changes playback tempo while preserving your selected pitch.</Text>
          </View>
          <View style={styles.speedPanel}>
            <Text style={styles.speedTitle}>Live voice pitch</Text>
            <Text style={styles.speedValue}>{({ '-1500': 'Ultra Bass', '-1400': 'Deep Bass', '-1300': 'Dark', '-1200': 'Warm', '-1100': 'Low', '-1000': 'Natural Low' } as Record<string, string>)[String(pitchCents)]}</Text>
            <Text style={styles.speedHint}>Choose a pitch character. The selected pitch setting remains unchanged.</Text>
            <View style={styles.speedControls}>
              <Pressable accessibilityRole="button" accessibilityLabel="Lower voice pitch" onPress={() => changePitch(pitchCents - 100)} disabled={pitchCents <= -1500} style={[styles.speedAdjustButton, pitchCents <= -1500 && styles.speedAdjustButtonDisabled]}>
                <Text style={styles.speedAdjustText}>−</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Reset voice pitch" onPress={() => changePitch(-1000)} style={styles.pitchResetButton}>
                <Text style={styles.speedPresetTextActive}>Reset</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Raise voice pitch" onPress={() => changePitch(pitchCents + 100)} disabled={pitchCents >= -1000} style={[styles.speedAdjustButton, pitchCents >= -1000 && styles.speedAdjustButtonDisabled]}>
                <Text style={styles.speedAdjustText}>+</Text>
              </Pressable>
            </View>
            <View style={styles.speedPresets}>
              {[-1500, -1400, -1300, -1200, -1100, -1000].map((cents) => (
                <Pressable key={cents} accessibilityRole="button" accessibilityLabel={`Select ${({ '-1500': 'Ultra Bass', '-1400': 'Deep Bass', '-1300': 'Dark', '-1200': 'Warm', '-1100': 'Low', '-1000': 'Natural Low' } as Record<string, string>)[String(cents)]} voice character`} accessibilityState={{ selected: pitchCents === cents }} onPress={() => changePitch(cents)} style={[styles.speedPreset, pitchCents === cents && styles.speedPresetActive]}>
                  <Text style={[styles.speedPresetText, pitchCents === cents && styles.speedPresetTextActive]}>{({ '-1500': 'Ultra Bass', '-1400': 'Deep Bass', '-1300': 'Dark', '-1200': 'Warm', '-1100': 'Low', '-1000': 'Natural Low' } as Record<string, string>)[String(cents)]}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.speedHint}>Voice character labels are display names only; each keeps its existing pitch setting.</Text>
          </View>
          </>
        )}
        {!!error && <Text style={styles.error}>{error}</Text>}
        {!connected && (
          <Pressable disabled={loading || connecting || !call} onPress={connectAudio} style={[styles.connectButton, (loading || connecting || !call) && { opacity: 0.55 }]}>
            <Text style={styles.connectText}>{connecting ? 'Connecting…' : 'Connect audio'}</Text>
          </Pressable>
        )}
        <Pressable disabled={loading || ending || !call} onPress={hangUp} style={[styles.endButton, (loading || ending || !call) && { opacity: 0.55 }]}>
          <Text style={styles.endText}>{ending ? 'Ending…' : 'End call'}</Text>
        </Pressable>
        <Pressable onPress={() => navigation.replace('Home')}><Text style={styles.back}>Back to reminders</Text></Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#101827' },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  brand: { color: '#9db7ff', fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  avatar: { width: 112, height: 112, borderRadius: 56, backgroundColor: '#263c68', alignItems: 'center', justifyContent: 'center', marginTop: 48, marginBottom: 28 },
  avatarText: { color: '#fff', fontSize: 34, fontWeight: '800' },
  title: { color: '#fff', fontSize: 23, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: '#b7c4da', marginTop: 9, fontSize: 14, textAlign: 'center' },
  notice: { backgroundColor: '#1b2a40', borderRadius: 16, padding: 18, marginTop: 32, width: '100%' },
  noticeTitle: { color: '#fff', fontWeight: '700', fontSize: 15, marginBottom: 8 },
  noticeText: { color: '#c0cce0', fontSize: 13, lineHeight: 20 },
  transcript: { color: '#9db7ff', fontSize: 12, lineHeight: 18, marginTop: 12 },
  speedPanel: { backgroundColor: '#1b2a40', borderRadius: 16, padding: 14, marginTop: 14, width: '100%', alignItems: 'center' },
  speedTitle: { color: '#fff', fontWeight: '700', fontSize: 14 },
  speedValue: { color: '#9db7ff', fontSize: 25, fontWeight: '800', marginVertical: 5 },
  speedControls: { flexDirection: 'row', gap: 16, marginBottom: 10 },
  speedAdjustButton: { backgroundColor: '#2d68cf', width: 42, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  speedAdjustButtonDisabled: { opacity: 0.4 },
  speedAdjustText: { color: '#fff', fontSize: 22, fontWeight: '700', lineHeight: 26 },
  pitchResetButton: { backgroundColor: '#43536b', minWidth: 64, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  speedPresets: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  speedPreset: { backgroundColor: '#263c55', paddingVertical: 7, paddingHorizontal: 9, borderRadius: 8 },
  speedPresetActive: { backgroundColor: '#2d68cf' },
  speedPresetText: { color: '#c0cce0', fontSize: 11, fontWeight: '600' },
  speedPresetTextActive: { color: '#fff' },
  speedHint: { color: '#91a3bd', fontSize: 10, textAlign: 'center', marginTop: 8 },
  voicePanel: { backgroundColor: '#1b2a40', borderRadius: 16, padding: 14, marginTop: 14, width: '100%', alignItems: 'center' },
  voiceList: { maxHeight: 180, width: '100%', marginTop: 8 },
  voicePreset: { backgroundColor: '#263c55', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, margin: 3 },
  error: { color: '#ff9d9d', marginTop: 18, textAlign: 'center' },
  connectButton: { backgroundColor: '#2d68cf', borderRadius: 28, paddingVertical: 15, paddingHorizontal: 42, marginTop: 30 },
  connectText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  endButton: { backgroundColor: '#d94b55', borderRadius: 28, paddingVertical: 15, paddingHorizontal: 42, marginTop: 14 },
  endText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  back: { color: '#9db7ff', marginTop: 24, fontWeight: '600' },
});
