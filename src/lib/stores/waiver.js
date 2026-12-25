import { get, writable } from 'svelte/store';
import { BERKELEY_OMNIUM_EVENT_ID } from '../events';
import { siteEvent } from '../siteEvent';
import { supabase } from '../supabaseClient';
import { withSupabaseReadTimeout } from '../utils/withTimeout';

function currentEventId(eventId) {
  if (eventId) return eventId;
  const site = get(siteEvent);
  return site.status === 'ready' && site.id ? site.id : BERKELEY_OMNIUM_EVENT_ID;
}

function createWaiverStore() {
  const { subscribe, set, update } = writable({
    text: '',
    version: 1,
    loading: false
  });

  const fetchCurrentWaiver = async (eventId) => {
    update(state => ({ ...state, loading: true }));
    const id = currentEventId(eventId);

    try {
      let query = supabase.from('waiver_settings').select('*');
      query = id === BERKELEY_OMNIUM_EVENT_ID ? query.eq('id', 1) : query.eq('event_id', id);
      const { data, error } = await withSupabaseReadTimeout(
        () => query.single(),
        'waiver.fetchCurrentWaiver'
      );

      if (error) {
        if (error.code === 'PGRST116') throw new Error("This event's waiver isn't available yet.");
        throw error;
      }

      set({
        text: data.waiver_text,
        version: data.version,
        loading: false
      });

      return data;
    } catch (error) {
      update(state => ({ ...state, loading: false }));
      throw error;
    }
  };

  return {
    subscribe,
    
    fetchCurrentWaiver,

    checkWaiverStatus: async (roleId = null, forEventId = null) => {
      const eventId = currentEventId(forEventId);
      const request = roleId == null && eventId !== BERKELEY_OMNIUM_EVENT_ID
        ? supabase.rpc('event_waiver_is_current', { p_event_id: eventId })
        : supabase.rpc('volunteer_waiver_is_current', { p_role_id: roleId });
      const { data, error } = await withSupabaseReadTimeout(
        () => request,
        'waiver.checkWaiverStatus'
      );
      if (error) throw error;
      return { hasSigned: data === true, needsToSign: data !== true };
    },

    signWaiver: async (consent, eventId) => {
      const id = currentEventId(eventId);
      const request = id === BERKELEY_OMNIUM_EVENT_ID
        ? supabase.rpc('sign_volunteer_waiver', { p_consent: consent })
        : supabase.rpc('sign_event_waiver', { p_consent: consent, p_event_id: id });
      const { data, error } = await request;
      if (error) throw error;
      return data;
    },

    updateWaiverText: async (newText) => {
      const { data, error } = await supabase
        .from('waiver_settings')
        .update({
          waiver_text: newText,
          version: supabase.raw('version + 1'),
          updated_at: new Date().toISOString()
        })
        .eq('id', 1)
        .select()
        .single();

      if (error) throw error;

      set({
        text: data.waiver_text,
        version: data.version,
        loading: false
      });

      return data;
    }
  };
}

export const waiver = createWaiverStore();

