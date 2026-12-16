  -- An open ticket, never spam (the definition the App Starter shares).
  (LOWER(ticket_status) = 'open' AND NOT COALESCE(is_ticket_spam, FALSE))
