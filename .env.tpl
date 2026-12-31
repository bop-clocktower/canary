# Local environment for canary. Holds 1Password references, never values.
#
#   op run --account my.1password.com --env-file=.env.tpl -- <command>
#
# 1Password fills these in for that one command; nothing is written to disk.
# --account keeps it on the personal account when a work account is signed in
# too. Add a line here whenever a new secret is needed locally. See "Secrets"
# in AGENTS.md for where each one lives in CI.

# Vercel: deploy the site by hand, or run the vercel CLI against the project.
VERCEL_TOKEN="op://Canary/Canary Vercel token/credential"
VERCEL_ORG_ID="op://Canary/Canary Vercel token/org id"
VERCEL_PROJECT_ID="op://Canary/Canary Vercel token/project id"

# Honeycomb: only in GitHub secrets so far. Store it in the Canary vault, then
# uncomment.
# HONEYCOMB_API_KEY="op://Canary/Honeycomb API key/credential"
