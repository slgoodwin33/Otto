-- People: office and cell numbers in their own columns (Samuel, Dec 22: "Split phone numbers").
-- Borrowed: vCard TEL types (cell / work / other), as Monica and Apple Contacts use them.
-- Additive: one new column; phone keeps its meaning (cell / mobile), phone_secondary stays as "other". Nothing dropped.
alter table public.people add column if not exists phone_office text;
comment on column public.people.phone is 'Cell (mobile) phone';
comment on column public.people.phone_office is 'Office / work phone';
comment on column public.people.phone_secondary is 'Other phone';

-- A number typed as "office … · cell …" (or "cell … · office …") in phone: move each half to its column.
-- Rows already split, or holding one plain number, are left as they are.
update public.people p
set phone_office = coalesce(p.phone_office, nullif(trim(substring(p.phone from '(?i)(?:office|work)\s*:?\s*([+0-9][0-9 ().+-]*[0-9])')), '')),
    phone = coalesce(nullif(trim(substring(p.phone from '(?i)(?:cell|mobile)\s*:?\s*([+0-9][0-9 ().+-]*[0-9])')), ''), p.phone)
where p.phone ~* '(office|work)' and p.phone ~* '(cell|mobile)';
