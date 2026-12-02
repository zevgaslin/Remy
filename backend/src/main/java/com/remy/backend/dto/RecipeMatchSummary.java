package com.remy.backend.dto;

import java.util.List;

public record RecipeMatchSummary(RecipeSummary recipe, double matchScore,
        List<String> matchedIngredients, List<String> missingIngredients,
        List<PreferenceCriterion> matchedPreferences, List<String> expiringIngredients,
        List<String> favoriteIngredients) {
    public static RecipeMatchSummary from(RecipeMatchResponse r) {
        return new RecipeMatchSummary(RecipeSummary.from(r.getRecipe()),r.getMatchScore(),
            r.getMatchedIngredients(),r.getMissingIngredients(),r.getMatchedPreferences(),
            r.getExpiringIngredients(),r.getFavoriteIngredients());
    }
}
