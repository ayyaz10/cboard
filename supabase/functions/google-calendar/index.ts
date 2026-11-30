import { createClient } from 'npm:@supabase/supabase-js@2';
import { createGoogleCalendarHandler } from './handler.js';

Deno.serve(createGoogleCalendarHandler({ createClient, env: (key: string) => Deno.env.get(key), fetchImpl: fetch }));
