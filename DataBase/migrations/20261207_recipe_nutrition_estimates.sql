CREATE TABLE IF NOT EXISTS public.recipe_nutrition_estimates (
 recipe_id bigint PRIMARY KEY REFERENCES public.nyt_recipies(id) ON DELETE CASCADE,
 calculation jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.recipe_nutrition_estimates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recipe_nutrition_estimates FROM anon,authenticated;
