package com.remy.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Builds NYT-only search projections from the documents imported directly into Supabase. */
@Component
@Order(0)
public class NytRecipeProjection implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    public NytRecipeProjection(JdbcTemplate jdbc, ObjectMapper mapper) { this.jdbc=jdbc; this.mapper=mapper; }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void run(ApplicationArguments arguments) throws Exception {
        var rows=jdbc.queryForList("""
            SELECT r.id,r.document::text AS document,
              NOT EXISTS (SELECT 1 FROM nyt_recipe_ingredients i WHERE i.recipe_id=r.id) AS needs_ingredients,
              NOT EXISTS (SELECT 1 FROM nyt_recipe_preference_tags t WHERE t.recipe_id=r.id) AS needs_tags
            FROM nyt_recipies r WHERE r.document IS NOT NULL AND (
              NOT EXISTS (SELECT 1 FROM nyt_recipe_ingredients i WHERE i.recipe_id=r.id)
              OR NOT EXISTS (SELECT 1 FROM nyt_recipe_preference_tags t WHERE t.recipe_id=r.id))
            """);
        var ingredients=new ArrayList<Object[]>();
        var tags=new ArrayList<Object[]>();
        for (var row:rows) {
            JsonNode document=mapper.readTree((String)row.get("document"));
            if (Boolean.TRUE.equals(row.get("needs_ingredients"))) {
                var unique=new LinkedHashMap<String,Object[]>();
                for (var item:document.path("ingredients")) {
                    String name=item.path("name").asText();
                    String key=name.toLowerCase(Locale.ROOT);
                    boolean optional=item.path("optional").asBoolean();
                    if (unique.containsKey(key)) {
                        var existing=unique.get(key);
                        existing[3]=null; existing[4]=null;
                        existing[5]=(Boolean)existing[5] && optional;
                    } else {
                        unique.put(key,new Object[]{row.get("id"),name,IngredientNameNormalizer.canonicalize(name),
                            item.path("quantity").isNumber()?item.get("quantity").doubleValue():null,
                            item.path("unit").isTextual()?item.get("unit").asText():null,optional});
                    }
                }
                ingredients.addAll(unique.values());
            }
            if (Boolean.TRUE.equals(row.get("needs_tags"))) {
                var unique=new HashSet<String>();
                for (var item:document.path("preferenceTags")) {
                    String name=item.path("name").asText().trim().toLowerCase(Locale.ROOT);
                    String value=item.path("value").asText().trim().toLowerCase(Locale.ROOT);
                    if (name.equals("diet")) value=switch (value) {
                        case "vegetariandiet" -> "vegetarian";
                        case "vegandiet" -> "vegan";
                        case "glutenfreediet" -> "gluten-free";
                        case "lowlactosediet" -> "low-lactose";
                        case "lowfatdiet" -> "low-fat";
                        case "lowsaltdiet" -> "low-salt";
                        case "lowcaloriediet" -> "low-calorie";
                        case "diabeticdiet" -> "diabetic";
                        default -> value;
                    };
                    if (unique.add(name+"\u0000"+value)) tags.add(new Object[]{row.get("id"),name,value});
                }
            }
        }
        if (!ingredients.isEmpty()) jdbc.batchUpdate("""
            INSERT INTO nyt_recipe_ingredients(recipe_id,ingredient_name,normalized_name,quantity,unit,optional)
            VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING
            """,ingredients);
        if (!tags.isEmpty()) jdbc.batchUpdate("""
            INSERT INTO nyt_recipe_preference_tags(recipe_id,preference_name,preference_value)
            VALUES (?,?,?) ON CONFLICT DO NOTHING
            """,tags);
    }
}
