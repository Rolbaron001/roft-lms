-- The Curiosa provider's look as Curiosa Foundation (Roland, 1 December 2026).
-- Colours from the Curiosa Foundation Logo Guide (2026): Navy #0A2B65,
-- Copper #CB876E, Blush #FBF3F2, and Montserrat with Open Sans. The sign-in
-- page shows the Foundation's logo (Heidi, 1 December 2026, in place of the
-- tree; the recoloured tree stays in public/curiosa-tree.png).
--
-- The legal name is NOT changed: certificates, Statements of Results, EISA
-- registrations and the enrolment form carry it, and the Foundation is not
-- yet registered as a learning provider. Once Roland confirms registration,
-- run the line at the end, on each server.
update organisations set
  display_name = 'Curiosa Foundation',
  primary_colour = '#0A2B65',
  accent_colour = '#CB876E',
  background_colour = '#FBF3F2',
  logo_url = '/curiosa-mark.png',
  sign_in_graphic_url = '/curiosa-logo.png',
  typeface = 'montserrat-open-sans',
  strapline = 'Recognition · Support · Growth'
where slug = 'curiosa';
select display_name, legal_name, primary_colour, accent_colour, background_colour, logo_url, sign_in_graphic_url, typeface, strapline from organisations where slug = 'curiosa';

-- Only once the Foundation is registered as a learning provider:
-- update organisations set legal_name = 'Curiosa Foundation NPC' where slug = 'curiosa';
