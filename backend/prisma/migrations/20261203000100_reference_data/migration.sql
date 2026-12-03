-- Reference data (HEALTH_DATA_ARCHITECTURE §1). Technical limits mirror the frontend
-- validateManual() ranges; they are physical plausibility limits, NOT clinical thresholds.
-- [EXT] limits for hrv and stress_index depend on the device method/scale and must be
-- confirmed with hardware documentation.
INSERT INTO metric_definitions
  (code, display_name, unit, value_kind, has_value2, manual_allowed, allowed_sources, tech_min, tech_max, tech2_min, tech2_max, decimals, rollup)
VALUES
  ('heart_rate',     'Nhịp tim',          'bpm',    'instant',      false, true,  ARRAY['watch','cuff','manual'],                     30,  220,    NULL, NULL, 0, 'avg'),
  ('hrv',            'HRV',               'ms',     'instant',      false, false, ARRAY['watch'],                                     1,   300,    NULL, NULL, 0, 'avg'),
  ('blood_pressure', 'Huyết áp',          'mmHg',   'instant',      true,  true,  ARRAY['cuff','watch','manual','verified_record'],   60,  260,    30,   160,  0, 'avg'),
  ('spo2',           'SpO₂',              '%',      'instant',      false, true,  ARRAY['watch','manual'],                            70,  100,    NULL, NULL, 0, 'avg'),
  ('sleep_duration', 'Thời gian ngủ',     'min',    'session',      false, true,  ARRAY['watch','manual'],                            30,  960,    NULL, NULL, 0, 'sum'),
  ('sleep_deep',     'Ngủ sâu',           'min',    'session',      false, false, ARRAY['watch'],                                     0,   600,    NULL, NULL, 0, 'sum'),
  ('steps',          'Số bước',           'steps',  'interval_sum', false, false, ARRAY['watch'],                                     0,   100000, NULL, NULL, 0, 'sum'),
  ('active_minutes', 'Phút vận động',     'min',    'interval_sum', false, false, ARRAY['watch'],                                     0,   1440,   NULL, NULL, 0, 'sum'),
  ('temperature',    'Nhiệt độ',          '°C',     'instant',      false, true,  ARRAY['watch','manual'],                            34,  43,     NULL, NULL, 1, 'avg'),
  ('stress_index',   'Chỉ số căng thẳng', 'score',  'instant',      false, false, ARRAY['watch'],                                     0,   100,    NULL, NULL, 0, 'avg'),
  ('weight',         'Cân nặng',          'kg',     'instant',      false, true,  ARRAY['manual'],                                    20,  300,    NULL, NULL, 1, 'last'),
  ('glucose',        'Đường huyết',       'mmol/L', 'instant',      false, true,  ARRAY['manual'],                                    1,   35,     NULL, NULL, 1, 'avg');

-- Consent purposes: version 0 = DRAFT. The legally approved text is an external dependency
-- (SECURITY_ARCHITECTURE §10 L1). Phase 20 must refuse to record consent against version 0
-- outside development/test.
INSERT INTO consent_purposes (code, version, title, body_markdown, required_for_device, default_expiry_days, published_at) VALUES
  ('device_data',        0, 'Thu thập dữ liệu từ thiết bị',          'DRAFT — chờ văn bản đã được duyệt pháp lý.', true,  NULL, NULL),
  ('ai_analysis',        0, 'Phân tích dữ liệu bằng AI',             'DRAFT — chờ văn bản đã được duyệt pháp lý.', false, NULL, NULL),
  ('family_sharing',     0, 'Chia sẻ dữ liệu với người thân',        'DRAFT — chờ văn bản đã được duyệt pháp lý.', false, NULL, NULL),
  ('provider_sharing',   0, 'Chia sẻ dữ liệu với cơ sở y tế',        'DRAFT — chờ văn bản đã được duyệt pháp lý.', false, 30,   NULL),
  ('emergency_location', 0, 'Chia sẻ vị trí khi khẩn cấp',           'DRAFT — chờ văn bản đã được duyệt pháp lý.', false, NULL, NULL),
  ('notifications',      0, 'Nhận thông báo',                         'DRAFT — chờ văn bản đã được duyệt pháp lý.', false, NULL, NULL);
