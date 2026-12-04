package ru.itmo.students.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;
import ru.itmo.students.entity.StudentEntity;
import java.util.Optional;
import java.util.Collection;
import java.util.List;

public interface StudentRepository extends JpaRepository<StudentEntity, Long>,
        JpaSpecificationExecutor<StudentEntity> {
    Optional<StudentEntity> findByIsu(Integer isu);
    boolean existsByIsu(Integer isu);
    Slice<StudentEntity> findAllBy(Pageable page);
    List<StudentEntity> findByIsuIn(Collection<Integer> isus);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select student from StudentEntity student where student.isu = :isu")
    Optional<StudentEntity> findByIsuForUpdate(@Param("isu") Integer isu);
}
