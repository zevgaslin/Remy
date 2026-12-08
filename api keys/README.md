# Local API keys

Put local API keys in `application-secrets.properties` in this folder. That file
is ignored by Git. The backend loads it when started from the repository root or
from `backend/`. Restart the backend after changing it.

```properties
USDA_API_KEY=your_actual_key
```

Get a key at https://fdc.nal.usda.gov/api-key-signup/.
Do not put keys in frontend code or `VITE_` variables. On Render, set the same
`USDA_API_KEY` environment variable on the **remy-backend** service instead of
uploading this folder. An environment variable takes precedence over the local file.

Future API keys can be added to the same local properties file when their backend
integrations are configured. No real credentials belong in the example file.
