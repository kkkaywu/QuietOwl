CREATE TABLE IF NOT EXISTS qo_workspace (
  space text PRIMARY KEY CHECK (space IN ('personal','sample')),
  settings jsonb NOT NULL,
  sample_time text,
  CHECK (space = 'sample' OR sample_time IS NULL)
);

CREATE TABLE IF NOT EXISTS qo_entity (
  space text REFERENCES qo_workspace,
  id text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  PRIMARY KEY (space,id)
);

-- A manually saved public profile does not schedule any reads.
CREATE TABLE IF NOT EXISTS qo_profile (
  space text NOT NULL,
  entity_id text NOT NULL,
  platform text NOT NULL,
  handle text NOT NULL,
  account_id text,
  PRIMARY KEY (space,platform,handle),
  FOREIGN KEY (space,entity_id) REFERENCES qo_entity
);

CREATE TABLE IF NOT EXISTS qo_goal (
  space text REFERENCES qo_workspace,
  id text NOT NULL,
  name text NOT NULL,
  objective text NOT NULL,
  active boolean NOT NULL,
  considerations jsonb NOT NULL,
  version int NOT NULL,
  PRIMARY KEY (space,id)
);

CREATE TABLE IF NOT EXISTS qo_binding (
  space text NOT NULL,
  goal_id text NOT NULL,
  entity_id text NOT NULL,
  role text NOT NULL,
  scope text NOT NULL,
  hours int NOT NULL CHECK (hours>=0),
  position int NOT NULL,
  PRIMARY KEY (space,goal_id,entity_id),
  FOREIGN KEY (space,goal_id) REFERENCES qo_goal,
  FOREIGN KEY (space,entity_id) REFERENCES qo_entity
);

CREATE TABLE IF NOT EXISTS qo_watch (
  space text NOT NULL,
  id text NOT NULL,
  entity_id text NOT NULL,
  channel_id text NOT NULL,
  spec jsonb NOT NULL,
  minutes int NOT NULL CHECK (minutes>=15),
  active boolean NOT NULL DEFAULT true,
  next_at timestamptz NOT NULL,
  last_at timestamptz,
  last_error text,
  last_count int,
  cursor_id text,
  lease_id text,
  lease_until timestamptz,
  PRIMARY KEY (space,id),
  UNIQUE (space,entity_id,spec),
  FOREIGN KEY (space,entity_id) REFERENCES qo_entity,
  FOREIGN KEY (space,channel_id) REFERENCES qo_entity
);

ALTER TABLE qo_watch ADD COLUMN IF NOT EXISTS initial_omissions jsonb NOT NULL DEFAULT '{}';
ALTER TABLE qo_watch ADD COLUMN IF NOT EXISTS reader_progress jsonb;
-- A previously bounded RSS window needs a baseline before it can grow.
ALTER TABLE qo_watch ADD COLUMN IF NOT EXISTS feed_limit int;
ALTER TABLE qo_watch ADD COLUMN IF NOT EXISTS last_window jsonb;

CREATE TABLE IF NOT EXISTS qo_capture (
  space text REFERENCES qo_workspace,
  id text NOT NULL,
  source_id text,
  observed_at timestamptz NOT NULL,
  status text NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY(space,id),
  FOREIGN KEY (space,source_id) REFERENCES qo_watch
);

CREATE TABLE IF NOT EXISTS qo_event (
  space text NOT NULL,
  id text NOT NULL,
  entity_id text NOT NULL,
  origin text NOT NULL,
  head int NOT NULL DEFAULT 0,
  last_ingest text,
  last_source_at timestamptz,
  PRIMARY KEY (space,id),
  UNIQUE (space,entity_id,origin),
  FOREIGN KEY (space,entity_id) REFERENCES qo_entity
);
ALTER TABLE qo_event ADD COLUMN IF NOT EXISTS last_source_at timestamptz;
CREATE INDEX IF NOT EXISTS qo_events_by_entity ON qo_event(space,entity_id,id);
CREATE INDEX IF NOT EXISTS qo_events_by_origin ON qo_event(space,origin);

CREATE TABLE IF NOT EXISTS qo_revision (
  space text NOT NULL,
  event_id text NOT NULL,
  revision int NOT NULL,
  observed_at timestamptz NOT NULL,
  capture_id text,
  payload jsonb NOT NULL,
  PRIMARY KEY (space,event_id,revision),
  FOREIGN KEY (space,event_id) REFERENCES qo_event,
  FOREIGN KEY (space,capture_id) REFERENCES qo_capture
);

CREATE TABLE IF NOT EXISTS qo_feedback (
  seq bigserial PRIMARY KEY,
  space text NOT NULL,
  goal_id text NOT NULL,
  event_id text NOT NULL,
  revision int NOT NULL,
  payload jsonb NOT NULL,
  FOREIGN KEY (space,goal_id) REFERENCES qo_goal,
  FOREIGN KEY (space,event_id,revision) REFERENCES qo_revision
);

CREATE INDEX IF NOT EXISTS qo_feedback_latest ON qo_feedback(space,goal_id,event_id,revision,seq DESC);
CREATE INDEX IF NOT EXISTS qo_due ON qo_watch(space,next_at) WHERE active;
CREATE INDEX IF NOT EXISTS qo_captures_by_time ON qo_capture(space,observed_at DESC);
CREATE INDEX IF NOT EXISTS qo_revisions_by_time ON qo_revision(space,observed_at DESC);

-- Per-space content store. A document is reusable text, not an independent
-- witness. The actual publisher and item identity belong to the capture.
CREATE TABLE IF NOT EXISTS qo_document (
  space text REFERENCES qo_workspace,
  id text NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY (space,id)
);
CREATE TABLE IF NOT EXISTS qo_capture_item (
  space text NOT NULL,
  capture_id text NOT NULL,
  item_index int NOT NULL CHECK (item_index >= 0),
  document_id text NOT NULL,
  PRIMARY KEY (space,capture_id,item_index),
  FOREIGN KEY (space,capture_id) REFERENCES qo_capture,
  FOREIGN KEY (space,document_id) REFERENCES qo_document
);
CREATE INDEX IF NOT EXISTS qo_items_by_document ON qo_capture_item(space,document_id);

-- Name matches are review candidates, separate from factual statements,
-- goal-specific feedback and delivery routes. A decision never follows a
-- changed revision automatically.
CREATE TABLE IF NOT EXISTS qo_mention (
  space text NOT NULL,
  event_id text NOT NULL,
  revision int NOT NULL,
  name_key text NOT NULL,
  source_key text NOT NULL,
  hit jsonb NOT NULL,
  reviewed_at timestamptz,
  chosen_entity text,
  PRIMARY KEY(space,event_id,revision,name_key),
  FOREIGN KEY(space,event_id,revision) REFERENCES qo_revision,
  FOREIGN KEY(space,chosen_entity) REFERENCES qo_entity,
  CHECK (chosen_entity IS NULL OR reviewed_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS qo_pending_mentions ON qo_mention(space,event_id,revision) WHERE reviewed_at IS NULL;
CREATE INDEX IF NOT EXISTS qo_decided_mentions ON qo_mention(space,source_key,name_key,reviewed_at DESC) WHERE chosen_entity IS NOT NULL;

CREATE TABLE IF NOT EXISTS qo_judgement (
  seq bigserial PRIMARY KEY,
  space text NOT NULL,
  goal_id text NOT NULL,
  consideration_id text NOT NULL,
  event_id text NOT NULL,
  revision int NOT NULL,
  payload jsonb NOT NULL,
  FOREIGN KEY(space,goal_id) REFERENCES qo_goal,
  FOREIGN KEY(space,event_id,revision) REFERENCES qo_revision
);
CREATE INDEX IF NOT EXISTS qo_judgement_latest ON qo_judgement(space,goal_id,consideration_id,event_id,seq DESC);

-- One durable job per directly followed person, separate from feed cursors.
CREATE TABLE IF NOT EXISTS qo_research_job (
  space text NOT NULL CHECK(space='personal'),
  entity_id text NOT NULL,
  config jsonb NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  due timestamptz NOT NULL,
  lease text,
  lease_until timestamptz,
  last_at timestamptz,
  last_full_at timestamptz,
  idle int NOT NULL DEFAULT 0,
  version int NOT NULL DEFAULT 0,
  seen int NOT NULL DEFAULT 0,
  report jsonb,
  progress text,
  signal_at timestamptz,
  PRIMARY KEY(space,entity_id),
  FOREIGN KEY(space,entity_id) REFERENCES qo_entity
);
CREATE INDEX IF NOT EXISTS qo_research_due ON qo_research_job(due) WHERE enabled;

-- Keep the source locator, exact edition, speaker and passage together. These
-- background records are not events and never backfill an inbox or a watch.
CREATE TABLE IF NOT EXISTS qo_research_source (
  space text NOT NULL, entity_id text NOT NULL, source_key text NOT NULL,
  revision int NOT NULL, document_id text NOT NULL,
  observed_at timestamptz NOT NULL, checked_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY(space,entity_id,source_key,revision),
  FOREIGN KEY(space,entity_id) REFERENCES qo_research_job,
  FOREIGN KEY(space,document_id) REFERENCES qo_document
);
CREATE TABLE IF NOT EXISTS qo_research_choice (
  space text NOT NULL, entity_id text NOT NULL, source_key text NOT NULL,
  revision int NOT NULL, approved boolean NOT NULL,
  PRIMARY KEY(space,entity_id,source_key),
  FOREIGN KEY(space,entity_id,source_key,revision) REFERENCES qo_research_source
);
CREATE TABLE IF NOT EXISTS qo_research_version (
  space text NOT NULL, entity_id text NOT NULL, version int NOT NULL,
  created_at timestamptz NOT NULL, delta jsonb NOT NULL,
  PRIMARY KEY(space,entity_id,version),
  FOREIGN KEY(space,entity_id) REFERENCES qo_research_job
);
CREATE TABLE IF NOT EXISTS qo_research_prefs (
  space text PRIMARY KEY REFERENCES qo_workspace,
  auto_start boolean NOT NULL DEFAULT false,
  read_limit int NOT NULL DEFAULT 300,
  model_limit int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS qo_research_usage (
  space text REFERENCES qo_workspace, month text NOT NULL,
  reads int NOT NULL DEFAULT 0, calls int NOT NULL DEFAULT 0,
  PRIMARY KEY(space,month)
);

CREATE TABLE IF NOT EXISTS qo_chat_turn (
  seq bigserial PRIMARY KEY,
  conversation uuid NOT NULL,
  payload jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS qo_chat_history ON qo_chat_turn(conversation, seq);
