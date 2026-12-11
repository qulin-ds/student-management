package dev.geeks.studentmanagement.audit;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.geeks.studentmanagement.student.dto.StudentDto;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

@Service
public class AuditService {
  private final AuditRepository repository;
  private final ObjectMapper mapper;

  public AuditService(AuditRepository repository, ObjectMapper mapper) {
    this.repository = repository;
    this.mapper = mapper;
  }

  public Map<String, Object> record(AuditAction action, StudentDto student, StudentDto previous) {
    String actionName = action.name().toLowerCase(java.util.Locale.ROOT);
    String eventId = UUID.randomUUID().toString();
    Instant occurredAt = Instant.now();
    String actor = SecurityContextHolder.getContext().getAuthentication().getName();
    Map<String, Object> details = new LinkedHashMap<>();
    if (previous != null) details.put("previous", previous);
    String studentJson = write(student);
    repository.saveAndFlush(
        new AuditEntry(
            eventId,
            occurredAt,
            actor,
            actionName,
            student.ISU(),
            studentJson,
            write(details)));
    Map<String, Object> event = new LinkedHashMap<>();
    event.put("type", "student.changed");
    event.put("eventId", eventId);
    event.put("occurredAt", occurredAt.toString());
    event.put("actor", actor);
    event.put("action", actionName);
    event.put("student", student);
    event.put("previous", previous);
    return event;
  }

  public List<Map<String, Object>> latest(int requestedLimit) {
    int limit = Math.max(1, Math.min(500, requestedLimit));
    return repository.findAllByOrderByOccurredAtDesc(PageRequest.of(0, limit)).stream()
        .map(
            entry -> {
              Map<String, Object> row = new LinkedHashMap<>();
              row.put("eventId", entry.getEventId());
              row.put("occurredAt", entry.getOccurredAt().toString());
              row.put("actor", entry.getActor());
              row.put("action", entry.getAction());
              row.put("studentIsu", entry.getStudentIsu());
              return row;
            })
        .toList();
  }

  private String write(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JsonProcessingException exception) {
      throw new IllegalStateException("Failed to serialize audit entry", exception);
    }
  }
}
