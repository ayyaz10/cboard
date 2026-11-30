import { createClient } from 'npm:@supabase/supabase-js@2';
import { createGmailHandler } from './handler.js';

Deno.serve(createGmailHandler({ createClient, env: (key: string) => Deno.env.get(key), fetchImpl: fetch }));
