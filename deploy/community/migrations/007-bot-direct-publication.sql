-- Direct publication replaces machine and human draft approval.
-- Preserve the global pause, quotas, accounts and all historical content/reviews.
UPDATE niuren_bot_settings
SET pause_auto_publish=0,default_review_required=0,version=version+1
WHERE id=1;
