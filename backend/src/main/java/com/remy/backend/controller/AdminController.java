package com.remy.backend.controller;

import com.remy.backend.repository.*;
import com.remy.backend.security.AdminOnly;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin")
@AdminOnly
public class AdminController {
    private final UserRepository users;
    private final PlannedMealRepository plans;
    private final MealLogRepository logs;

    public AdminController(UserRepository users, PlannedMealRepository plans, MealLogRepository logs) {
        this.users = users;
        this.plans = plans;
        this.logs = logs;
    }

    public record UserSummary(Long id, String username, String email, String role) {}
    public record MealSummary(Long id, Long userId, String date, String slot, String recipeName, String status) {}
    public record Overview(List<UserSummary> users, List<MealSummary> meals) {}

    @GetMapping("/overview")
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public Overview overview() {
        var userRows = users.findAll().stream()
                .map(u -> new UserSummary(u.getId(), u.getUsername(), u.getEmail(), u.getRole().name())).toList();
        var meals = new java.util.ArrayList<MealSummary>();
        for (Object[] row : plans.findAdminRows()) {
            meals.add(new MealSummary((Long) row[0], (Long) row[1], row[2].toString(),
                    (String) row[3], (String) row[4], "Planned"));
        }
        for (var log : logs.findAll()) {
            meals.add(new MealSummary(log.id, log.userId, log.eatenOn.toString(), log.slot, log.recipeName, "Logged"));
        }
        meals.sort(java.util.Comparator.comparing(MealSummary::date).reversed());
        return new Overview(userRows, meals);
    }
}
