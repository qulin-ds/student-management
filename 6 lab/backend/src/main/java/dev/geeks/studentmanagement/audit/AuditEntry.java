package dev.geeks.studentmanagement.audit;

import dev.geeks.studentmanagement.auth.model.InstantTimestampConverter;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "audit_entries")
public class AuditEntry {
  @Id
  private String eventId;

  @Convert(converter = InstantTimestampConverter.class)
  @Column(nullable = false, columnDefinition = "TIMESTAMP WITH TIME ZONE")
  private Instant occurredAt;

  @Column(nullable = false)
  private String actor;

  @Column(nullable = false)
  private String action;

  @Column(nullable = false)
  private Integer studentIsu;

  @Column(columnDefinition = "TEXT")
  private String student;

  @Column(columnDefinition = "TEXT")
  private String details;

  protected AuditEntry() {}

  public AuditEntry(
      String eventId,
      Instant occurredAt,
      String actor,
      String action,
      Integer studentIsu,
      String student,
      String details) {
    this.eventId = eventId;
    this.occurredAt = occurredAt;
    this.actor = actor;
    this.action = action;
    this.studentIsu = studentIsu;
    this.student = student;
    this.details = details;
  }

  public String getEventId() {
    return eventId;
  }

  public Instant getOccurredAt() {
    return occurredAt;
  }

  public String getActor() {
    return actor;
  }

  public String getAction() {
    return action;
  }

  public Integer getStudentIsu() {
    return studentIsu;
  }

  public String getStudent() {
    return student;
  }

  public String getDetails() {
    return details;
  }
}
