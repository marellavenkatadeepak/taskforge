ALTER TABLE users ADD COLUMN preferences jsonb NOT NULL DEFAULT '{"theme":"dark","notify":false}';
ALTER TABLE flow_nodes ADD COLUMN bindings jsonb NOT NULL DEFAULT '{}';
ALTER TABLE flow_nodes ADD COLUMN error text;
CREATE TABLE audit_log(id bigserial PRIMARY KEY,actor integer REFERENCES users,action text NOT NULL,target text,ts float8 NOT NULL);
CREATE INDEX audit_time ON audit_log(ts);
CREATE TABLE heartbeats(worker text REFERENCES workers, ts float8, rss_mb float8,cpu_percent float8,PRIMARY KEY(worker,ts));
CREATE INDEX heartbeat_time ON heartbeats(ts);
CREATE INDEX job_quota ON jobs(owner) WHERE finished IS NULL;
CREATE INDEX outbox_due ON outbox(available);
CREATE INDEX terminal_jobs ON jobs(finished) WHERE finished IS NOT NULL;
CREATE INDEX worker_jobs ON jobs(worker,owner);
CREATE INDEX token_expiry ON tokens(expires);
ALTER TABLE jobs ADD CONSTRAINT valid_state CHECK (state IN ('created','scheduled','queued','running','completed','retrying','cancelled','dead_letter'));
CREATE TABLE dispatch_clock(id int PRIMARY KEY,ts float8 NOT NULL);

