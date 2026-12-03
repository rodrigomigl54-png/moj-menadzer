-- Lookups the public site host needs before tenant context is known (SECURITY DEFINER, minimal columns).
CREATE OR REPLACE FUNCTION sys_site_by_preview_token(p_token text)
RETURNS TABLE(site_id uuid, business_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT id, business_id FROM sites WHERE preview_token = p_token AND length(p_token) >= 24 $$;
GRANT EXECUTE ON FUNCTION sys_site_by_preview_token(text) TO mm_app;
CREATE INDEX IF NOT EXISTS messages_conv_idx ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS action_requests_status_idx ON action_requests(business_id, status, created_at);
CREATE INDEX IF NOT EXISTS events_type_idx ON events(business_id, type, id);
CREATE OR REPLACE FUNCTION sys_voice_session(p_id uuid)
RETURNS TABLE(business_id uuid, surface text) LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT business_id, surface FROM voice_sessions WHERE id = p_id $$;
GRANT EXECUTE ON FUNCTION sys_voice_session(uuid) TO mm_app;
CREATE TABLE automation_cursors (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  last_event_id bigint NOT NULL DEFAULT 0,
  last_daily date
);
SELECT mm_enable_tenant_rls('automation_cursors');
GRANT SELECT, INSERT, UPDATE, DELETE ON automation_cursors TO mm_app;
CREATE OR REPLACE FUNCTION sys_businesses_with_enabled_automations()
RETURNS TABLE(business_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT DISTINCT business_id FROM automations WHERE state = 'enabled' $$;
GRANT EXECUTE ON FUNCTION sys_businesses_with_enabled_automations() TO mm_app;
