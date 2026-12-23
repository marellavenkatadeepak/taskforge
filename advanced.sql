CREATE TABLE IF NOT EXISTS schedules(
 id text PRIMARY KEY, owner int NOT NULL REFERENCES users, spec jsonb NOT NULL,
 cron text NOT NULL, zone text NOT NULL, due float8 NOT NULL, paused boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS schedules_due ON schedules(due) WHERE NOT paused;
CREATE INDEX IF NOT EXISTS schedules_owner ON schedules(owner);
CREATE TABLE IF NOT EXISTS schedule_runs(
 schedule text REFERENCES schedules, due float8, job text NOT NULL UNIQUE REFERENCES jobs,
 PRIMARY KEY(schedule,due)
);
CREATE TABLE IF NOT EXISTS flows(
 id text PRIMARY KEY, owner int NOT NULL REFERENCES users, created float8 NOT NULL,
 state text NOT NULL DEFAULT 'running', checked float8 NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS flow_owner ON flows(owner,created DESC);
CREATE INDEX IF NOT EXISTS flow_ready ON flows(checked) WHERE state='running';
CREATE TABLE IF NOT EXISTS flow_nodes(
 flow text REFERENCES flows, id text, ordinal int NOT NULL, spec jsonb NOT NULL,
 condition text NOT NULL, job text UNIQUE REFERENCES jobs, state text NOT NULL DEFAULT 'waiting',
 PRIMARY KEY(flow,id), UNIQUE(flow,ordinal)
);
CREATE TABLE IF NOT EXISTS flow_edges(
 flow text, child text, parent text, PRIMARY KEY(flow,child,parent),
 FOREIGN KEY(flow,child) REFERENCES flow_nodes(flow,id),
 FOREIGN KEY(flow,parent) REFERENCES flow_nodes(flow,id)
);
