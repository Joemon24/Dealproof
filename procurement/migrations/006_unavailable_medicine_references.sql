CREATE TABLE IF NOT EXISTS unavailable_medicine_references (
  id VARCHAR(80) PRIMARY KEY,
  org_id VARCHAR(80) NOT NULL,
  wholesaler_id VARCHAR(80) NOT NULL,
  reference_id VARCHAR(100) NOT NULL,
  name TEXT NOT NULL,
  source VARCHAR(40) NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  at VARCHAR(40) NOT NULL,
  dismissed_at VARCHAR(40),
  FOREIGN KEY(org_id) REFERENCES organizations(id),
  FOREIGN KEY(wholesaler_id) REFERENCES organizations(id)
);
CREATE INDEX idx_unavailable_reference_org ON unavailable_medicine_references(org_id,at);
CREATE TABLE IF NOT EXISTS unavailable_reference_reads (
  reference_notice_id VARCHAR(80) NOT NULL,
  user_id VARCHAR(80) NOT NULL,
  read_at VARCHAR(40) NOT NULL,
  PRIMARY KEY(reference_notice_id,user_id),
  FOREIGN KEY(reference_notice_id) REFERENCES unavailable_medicine_references(id) ON DELETE CASCADE,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
