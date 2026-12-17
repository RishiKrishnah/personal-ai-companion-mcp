import Config from 'react-native-config';
import { supabase } from './supabase';

const API_URL = Config.COMPANION_API_URL?.replace(/\/$/, '');

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_URL) throw new Error('Companion API URL is not configured.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Please sign in again to use voice calls.');

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || body.message || `Voice call request failed (${response.status}).`);
  return body as T;
}

export type VoiceCallSession = {
  id: string;
  reminder_id: string;
  status: string;
  initiation_mode: string;
  title: string;
  created_at: string;
};

export type VoicePreferences = {
  enabled: boolean;
  incoming_mode: 'automatic' | 'notification' | 'both';
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  timezone: string;
  max_calls_per_day: number;
};

export function getVoicePreferences() {
  return request<{ item: VoicePreferences }>('/api/voice/preferences');
}

export function saveVoicePreferences(item: VoicePreferences) {
  return request<{ item: VoicePreferences }>('/api/voice/preferences', {
    method: 'PUT',
    body: JSON.stringify(item),
  });
}

export function getVoiceSessions() {
  return request<{ items: VoiceCallSession[] }>('/api/voice/sessions');
}

export function respondToVoiceCall(sessionId: string, status: 'accepted' | 'declined') {
  return request<{ item: VoiceCallSession }>(`/api/voice/sessions/${encodeURIComponent(sessionId)}/respond`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
}

export function getGeminiLiveCredential(sessionId: string, voiceName = 'Aoede') {
  return request<{
    ephemeral_token: string;
    expires_at: string;
    model: string;
    voice_name: string;
    websocket_url: string;
    transport: 'websocket';
    input_audio: string;
    output_audio: string;
  }>(`/api/voice/sessions/${encodeURIComponent(sessionId)}/live-credential?voice_name=${encodeURIComponent(voiceName)}`, { method: 'POST' });
}

export function endVoiceCall(sessionId: string) {
  return request<{ item: VoiceCallSession | null }>(`/api/voice/sessions/${encodeURIComponent(sessionId)}/end`, {
    method: 'POST',
  });
}
