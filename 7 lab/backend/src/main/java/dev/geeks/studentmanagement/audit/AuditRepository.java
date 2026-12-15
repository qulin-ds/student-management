package dev.geeks.studentmanagement.audit;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AuditRepository extends JpaRepository<AuditEntry, String> {
  List<AuditEntry> findAllByOrderByOccurredAtDesc(Pageable pageable);
}
