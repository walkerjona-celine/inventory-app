-- Dec 7 2026: rename the separate Regular products (not Canadian Classics) so Sales posts saying
-- "Canadian" / "Canadian full" / "Canadian light" are not confused with them.
-- Display names become "CF - Brown" and "CL - Brown". Codes stay CANADIAN_CF / CANADIAN_CL
-- (history and movements key on product id). sort_order left as-is so the sheet and app row
-- order stay BF, BL, CF - Brown, CL - Brown, CF, CL, ...
-- Already applied to the live project through the REST API on Dec 7 2026.
update products set display_name='CF - Brown' where code='CANADIAN_CF';
update products set display_name='CL - Brown' where code='CANADIAN_CL';
