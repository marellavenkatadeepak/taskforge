CREATE TABLE IF NOT EXISTS users(id serial PRIMARY KEY,email text UNIQUE NOT NULL, password text NOT NULL,role text DEFAULT 'member');
CREATE TABLE IF NOT EXISTS tokens(digest text PRIMARY KEY,owner int REFERENCES users,label text,expires float8);
CREATE TABLE IF NOT EXISTS queues(name text PRIMARY KEY,paused boolean DEFAULT false);
INSERT INTO queues(name) VALUES('fast'),('default'),('batch') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS workers(name text PRIMARY KEY,started float8,last_seen float8);
CREATE TABLE IF NOT EXISTS jobs(
 id text PRIMARY KEY, owner int REFERENCES users, spec jsonb NOT NULL, state text NOT NULL,
 queue text REFERENCES queues, priority int, idem text, created float8, due float8, queued float8, started float8, finished float8,
 worker text REFERENCES workers, attempt int DEFAULT 0, error text, UNIQUE(owner,idem));
CREATE INDEX IF NOT EXISTS timeline ON jobs(owner,created DESC);
CREATE INDEX IF NOT EXISTS pending ON jobs(state,due);
CREATE TABLE IF NOT EXISTS outbox(job text PRIMARY KEY REFERENCES jobs, available float8);
CREATE TABLE IF NOT EXISTS attempts(job text REFERENCES jobs,n int, worker text REFERENCES workers, started float8, finished float8,error text,PRIMARY KEY(job,n));
CREATE TABLE IF NOT EXISTS events(id bigserial PRIMARY KEY,job text REFERENCES jobs,ts float8,state text,detail text);
CREATE INDEX IF NOT EXISTS job_events ON events(job,id);
CREATE TABLE IF NOT EXISTS results(job text PRIMARY KEY REFERENCES jobs,output jsonb);
