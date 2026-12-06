-- Dec 6 2026, after the physical count (already applied to the live project through the REST API; ids unchanged).
-- GF (id 8, old Goose Full) -> GR (Goose Red); Dumont Originals (id 18) -> dM Original; Crush Mixed (id 40) retired;
-- sort_order = alphabetical by display name inside each family (inactive products last in their family).
update products set code='GR', display_name='GR' where id=8;
update products set code='DM_ORIGINAL', display_name='dM Original' where id=18;
update products set active=false where id=40;
-- sort_order was then reassigned 1..44: Regular (BF, BL, Canadian CF, Canadian CL, CF, CL, CM, CO, CS, Discount Lights,
-- dM Original, GB, GR, NF, NL, PFF, PFL, PFM, Putters, RGF, RGL, then inactive minivan), Real, PT, Crush, Slims.
