package com.remy.backend.controller;

import com.remy.backend.service.RecipeCatalogService;
import com.remy.backend.support.PostgresTestDatabase;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class PostgresRecipeSearchTest {
    @DynamicPropertySource static void database(DynamicPropertyRegistry registry) {
        PostgresTestDatabase.configure(registry,"search_test");
    }
    @Autowired TestRestTemplate http;
    @Autowired RecipeCatalogService catalog;
    @Autowired JdbcTemplate jdbc;
    @BeforeEach void loadRecipes() throws Exception { catalog.importFolder(Path.of("src/test/resources/recipes")); }

    @Autowired com.remy.backend.service.NytRecipeProjection nytProjection;

    @Test void legacyCatalogNeverAppearsInListSearchRandomFeedOrDetails() {
        jdbc.execute("CREATE TABLE IF NOT EXISTS recipe (id bigint primary key, name text)");
        jdbc.update("INSERT INTO recipe(id,name) VALUES (99999999,'Legacy Only Recipe') ON CONFLICT DO NOTHING");
        assertThat(search(Map.of("query","Legacy Only Recipe"))).isEmpty();
        assertThat(Arrays.asList(http.getForObject("/api/recipes",Map[].class)))
                .noneMatch(r -> "Legacy Only Recipe".equals(r.get("name")));
        assertThat(Arrays.asList(http.getForObject("/api/recipes/feed?limit=100",Map[].class)))
                .noneMatch(r -> "Legacy Only Recipe".equals(r.get("name")));
        assertThat(names(search(Map.of("random",true)))).doesNotContain("Legacy Only Recipe");
        assertThat(http.getForEntity("/api/recipes/99999999",Map.class).getStatusCode().value()).isEqualTo(404);
    }

    @Test void directlyImportedNytDocumentsGainSearchableIngredientsAndTagsOnce() throws Exception {
        Long id=jdbc.queryForObject("SELECT id FROM nyt_recipies WHERE name='Garlic Butter Pasta'",Long.class);
        jdbc.update("DELETE FROM nyt_recipe_ingredients WHERE recipe_id=?",id);
        jdbc.update("DELETE FROM nyt_recipe_preference_tags WHERE recipe_id=?",id);
        jdbc.update("UPDATE nyt_recipies SET document=jsonb_set(document,'{preferenceTags}', '[{\"name\":\"diet\",\"value\":\"VegetarianDiet\"}]'::jsonb) WHERE id=?",id);
        nytProjection.run(null);
        Long ingredientId=jdbc.queryForObject("SELECT min(id) FROM nyt_recipe_ingredients WHERE recipe_id=?",Long.class,id);
        nytProjection.run(null);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM nyt_recipe_ingredients WHERE recipe_id=?",Long.class,id)).isEqualTo(5);
        assertThat(jdbc.queryForObject("SELECT min(id) FROM nyt_recipe_ingredients WHERE recipe_id=?",Long.class,id)).isEqualTo(ingredientId);
        assertThat(names(search(Map.of("query","garlic butter pasta","preferences",
                List.of(Map.of("name","diet","value","vegetarian")),
                "ingredients",List.of("pastas","cloves of garlic","butter","parmesan"),"requireAllIngredients",true))))
                .containsExactly("Garlic Butter Pasta");
    }

    @Test void recipeCardsAreBoundedSearchableAndKeepFullDetailsBehindTheIdEndpoint() {
        var first=http.getForObject("/api/recipes/cards?limit=2",Map[].class);
        var second=http.getForObject("/api/recipes/cards?limit=2&offset=2",Map[].class);
        assertThat(first).hasSize(2); assertThat(second).hasSize(2);
        assertThat(Arrays.stream(first).map(r->r.get("id")).toList())
                .doesNotContainAnyElementsOf(Arrays.stream(second).map(r->r.get("id")).toList());
        for (var card:first) {
            assertThat(card).containsEntry("summary",true).doesNotContainKeys("document","instructions","ingredients","preferenceTags");
            assertThat(((String)card.get("description")).length()).isLessThanOrEqualTo(240);
        }
        var matches=http.getForObject("/api/recipes/cards?query={query}&limit=2",Map[].class,"GARLIC BUTTER");
        assertThat(matches).hasSize(1);
        assertThat(matches[0]).containsEntry("name","Garlic Butter Pasta");
        var detail=http.getForObject("/api/recipes/"+matches[0].get("id"),Map.class);
        assertThat((List)((Map)detail.get("document")).get("instructions")).hasSize(11);
        assertThat((List)detail.get("ingredients")).hasSize(5);
        assertThat(http.getForObject("/api/recipes/cards?offset=1000",Map[].class)).isEmpty();
        assertThat(http.getForObject("/api/recipes/cards?limit=0&offset=-1",Map[].class)).hasSize(1);
    }

    @Test void feedAndSearchReturnCardsRatherThanRecipeDocuments() {
        var feed=http.getForObject("/api/recipes/feed?limit=2",Map[].class);
        assertThat(feed).hasSize(2);
        for (var card:feed) assertThat(card).containsEntry("summary",true)
                .doesNotContainKeys("document","instructions","ingredients","preferenceTags");
        var match=(Map)search(Map.of("query","garlic butter pasta")).get(0).get("recipe");
        assertThat(match).containsEntry("summary",true).doesNotContainKeys("document","instructions","ingredients");
    }

    private List<Map> search(Map<String,Object> request) {
        var response=http.postForEntity("/api/recipes/search",request,Map[].class);
        assertThat(response.getStatusCode().value()).isEqualTo(200);
        return Arrays.asList(response.getBody());
    }
    private List<String> names(List<Map> matches) {
        return matches.stream().map(m->(String)((Map)m.get("recipe")).get("name")).toList();
    }
    @Test void keywordSearchFiltersCaseInsensitivelyAndRequiresEachWord() {
        assertThat(names(search(Map.of("query","  CHICKEN  "))))
                .containsExactly("Homemade Chicken Noodle Soup","Lemon Yogurt Chicken");
        assertThat(names(search(Map.of("query","garlic butter"))))
                .contains("Garlic Butter Pasta").doesNotContain("Lemon Yogurt Chicken");
        assertThat(names(search(Map.of("query","dessert")))).containsExactly("Chocolate Chunk Cookies");
        assertThat(search(Map.of("query","does-not-exist"))).isEmpty();
    }
    @Test void randomSelectionReturnsOneRecipeAndHonorsTheDiet() {
        assertThat(search(Map.of("random", true))).hasSize(1);
        var matches = search(Map.of("random", true, "preferences",
                List.of(Map.of("name", "diet", "value", "vegetarian"))));
        assertThat(matches).hasSize(1);
        assertThat(names(search(Map.of("preferences",
                List.of(Map.of("name", "diet", "value", "vegetarian"))))))
                .containsAll(names(matches));
        assertThat(search(Map.of("random", true, "preferences",
                List.of(Map.of("name", "diet", "value", "nonexistent-diet"))))).isEmpty();
    }

    @Test void literalSearchDoesNotTreatSqlOrWildcardsAsCommands() {
        assertThat(search(Map.of("query","' OR 1=1 --"))).isEmpty();
        assertThat(search(Map.of("query","%"))).isEmpty();
    }
    @Test void searchesJsonKeywordsAndCombinesDietWithKeyword() {
        jdbc.update("UPDATE nyt_recipies SET document=jsonb_set(document,'{keywords}','[\"weeknight-special\"]'::jsonb) WHERE name='Garlic Butter Pasta'");
        assertThat(names(search(Map.of("query","weeknight-special")))).containsExactly("Garlic Butter Pasta");
        assertThat(search(Map.of("query","chicken","preferences",List.of(Map.of("name","diet","value","vegetarian"))))).isEmpty();
    }
    @Test void sqlPantryMatchingKeepsAliasesAndRequiredIngredients() {
        var matches=search(Map.of("query","pasta","ingredients",List.of("pastas","cloves of garlic","butter","parmesan"),"requireAllIngredients",true));
        assertThat(names(matches)).containsExactly("Garlic Butter Pasta");
        assertThat(((Number)matches.get(0).get("matchScore")).doubleValue()).isEqualTo(100);
        assertThat((List)matches.get(0).get("missingIngredients")).isEmpty();
        assertThat(search(Map.of("query","pasta","ingredients",List.of("garlic"),"requireAllIngredients",true))).isEmpty();
        assertThat(search(Map.of("requireAllIngredients",true))).isEmpty();
    }
    @Test void expiringSoonKeepsOnlyRecipesThatUseThemMostUsedFirst() {
        var matches=search(Map.of("ingredients",List.of("rice"),"expiringIngredients",List.of("broccoli","cheddar")));
        assertThat(names(matches)).containsExactly("Broccoli Cheddar Rice Skillet","Veggie Stir Fry Rice Bowl",
                "Spinach Egg Breakfast Wrap","Easy Mac and Cheese","Classic Beef Chili");
        assertThat((List)matches.get(0).get("expiringIngredients")).containsExactly("Broccoli","Cheddar");
        assertThat(((Number)matches.get(0).get("matchScore")).doubleValue()).isEqualTo(100);
        assertThat((List)matches.get(1).get("expiringIngredients")).containsExactly("Broccoli");
        assertThat((List)search(Map.of("query","pasta")).get(0).get("expiringIngredients")).isEmpty();
    }
    @Test void favoriteIngredientsKeepsOnlyRecipesThatUseThemMostUsedFirst() {
        var matches=search(Map.of("ingredients",List.of("rice"),"favoriteIngredients",List.of("broccoli","cheddar")));
        assertThat(names(matches)).containsExactly("Broccoli Cheddar Rice Skillet","Veggie Stir Fry Rice Bowl",
                "Spinach Egg Breakfast Wrap","Easy Mac and Cheese","Classic Beef Chili");
        assertThat((List)matches.get(0).get("favoriteIngredients")).containsExactly("Broccoli","Cheddar");
        assertThat(((Number)matches.get(0).get("matchScore")).doubleValue()).isEqualTo(100);
        assertThat((List)matches.get(1).get("favoriteIngredients")).containsExactly("Broccoli");
        assertThat((List)search(Map.of("query","pasta")).get(0).get("favoriteIngredients")).isEmpty();
    }
    @Test void paginationAndDetailsUseStoredSupabaseShape() {
        var first=http.getForObject("/api/recipes/feed?limit=2",Map[].class);
        var next=http.getForObject("/api/recipes/feed?limit=2&offset=2",Map[].class);
        assertThat(first).hasSize(2); assertThat(next).hasSize(2);
        assertThat(Arrays.stream(first).map(r->r.get("id")).toList())
                .doesNotContainAnyElementsOf(Arrays.stream(next).map(r->r.get("id")).toList());
        var pasta=(Map)search(Map.of("query","garlic butter pasta")).get(0).get("recipe");
        var detail=http.getForEntity("/api/recipes/"+pasta.get("id"),Map.class);
        assertThat(detail.getStatusCode().value()).isEqualTo(200);
        var document=(Map)detail.getBody().get("document");
        assertThat((List)document.get("instructions")).hasSize(11);
        assertThat((List)detail.getBody().get("ingredients")).hasSize(5);
        assertThat(http.getForEntity("/api/recipes/99999999",Map.class).getStatusCode().value()).isEqualTo(404);
    }
    @Test void editingImportedRecipeKeepsJsonAndCompatibilityFieldsTogether() {
        var pasta=(Map)search(Map.of("query","garlic butter pasta")).get(0).get("recipe");
        String url="/api/recipes/"+pasta.get("id");
        http.put(url,Map.of("name","Edited Pasta","instructions","Boil water.\n\nCook the pasta."));
        var updated=http.getForObject(url,Map.class);
        assertThat(updated.get("name")).isEqualTo("Edited Pasta");
        var document=(Map)updated.get("document");
        assertThat(document.get("name")).isEqualTo("Edited Pasta");
        assertThat((List)document.get("instructions")).hasSize(2);
    }
}
