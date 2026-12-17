import mongoose from 'mongoose';
import { connectDB, disconnectDB } from './config/db.js';
import Student from './models/Student.js';
import Course from './models/Course.js';
import Mark from './models/Mark.js';
import Timetable from './models/Timetable.js';
import AcademicRecord from './models/AcademicRecord.js';
import LeaveApplication from './models/LeaveApplication.js';
import User from './models/User.js';
import { buildSampleTimetable } from './services/timetable.service.js';
import { buildAcademicRecords } from './services/academicHistory.service.js';
import { currentAcademicYear } from './utils/academic.js';

/**
 * Adds the demo records for the timetable, academic history and leave features
 * to an existing database. It only inserts what is missing: no document is
 * deleted, and running it again adds nothing.
 *
 * Run it with: npm run seed:missing
 */

const ACADEMIC_YEAR = currentAcademicYear();

const startOfDay = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

async function backfill() {
  await connectDB();

  // Existing students were created before academicYear was stored on the record.
  const yearFill = await Student.updateMany(
    { $or: [{ academicYear: { $exists: false } }, { academicYear: null }, { academicYear: '' }] },
    { $set: { academicYear: ACADEMIC_YEAR } }
  );
  if (yearFill.modifiedCount > 0) {
    console.log(`Set academicYear ${ACADEMIC_YEAR} on ${yearFill.modifiedCount} students`);
  }

  const students = await Student.find({}).sort({ rollNumber: 1 }).lean();
  const courses = await Course.find({}).sort({ code: 1 }).lean();

  // ------------------------------------------------------------------
  // Academic history: one published sheet per past semester and one
  // in-progress sheet for the current semester, per student.
  // ------------------------------------------------------------------
  const marks = await Mark.find({}).select('student course score maxScore').lean();
  const marksByStudent = new Map();
  marks.forEach((mark) => {
    const studentKey = String(mark.student);
    if (!marksByStudent.has(studentKey)) marksByStudent.set(studentKey, new Map());
    const perCourse = marksByStudent.get(studentKey);
    const courseKey = String(mark.course);
    const row = perCourse.get(courseKey) || { score: 0, maxScore: 0 };
    row.score += mark.score;
    row.maxScore += mark.maxScore;
    perCourse.set(courseKey, row);
  });

  const existingRecords = await AcademicRecord.find({}).select('student semester').lean();
  const recordKeys = new Set(
    existingRecords.map((record) => `${record.student}-${record.semester}`)
  );

  const recordDocs = [];
  students.forEach((student) => {
    const studentCourses = Array.isArray(student.courses) && student.courses.length > 0
      ? courses.filter((course) => student.courses.map(String).includes(String(course._id)))
      : courses.filter(
          (course) =>
            course.department === student.department && course.semester === student.semester
        );

    const records = buildAcademicRecords({
      student,
      courses: studentCourses,
      marksByCourse: marksByStudent.get(String(student._id)) || new Map(),
      currentSemester: student.semester || 5,
      currentAcademicYear: student.academicYear || ACADEMIC_YEAR,
    });

    records.forEach((record) => {
      const key = `${student._id}-${record.semester}`;
      if (!recordKeys.has(key)) {
        recordKeys.add(key);
        recordDocs.push(record);
      }
    });
  });

  if (recordDocs.length > 0) {
    await AcademicRecord.insertMany(recordDocs, { ordered: false });
  }
  console.log(`Added ${recordDocs.length} academic records`);

  // ------------------------------------------------------------------
  // Timetables: one published weekly timetable per class group.
  // ------------------------------------------------------------------
  const groups = new Map();
  students.forEach((student) => {
    const key = [
      student.department,
      student.semester,
      String(student.section || 'A').toUpperCase(),
      student.academicYear || ACADEMIC_YEAR,
    ].join('|');
    if (!groups.has(key)) {
      groups.set(key, {
        department: student.department,
        semester: student.semester,
        section: String(student.section || 'A').toUpperCase(),
        academicYear: student.academicYear || ACADEMIC_YEAR,
      });
    }
  });

  let timetableCount = 0;
  for (const group of groups.values()) {
    const existing = await Timetable.findOne({
      department: group.department,
      semester: group.semester,
      section: group.section,
      academicYear: group.academicYear,
    }).select('_id').lean();
    if (existing) continue;

    const groupCourses = courses.filter(
      (course) => course.department === group.department && course.semester === group.semester
    );
    if (groupCourses.length === 0) continue;

    await Timetable.create(
      buildSampleTimetable({
        courses: groupCourses,
        department: group.department,
        semester: group.semester,
        section: group.section,
        academicYear: group.academicYear,
      })
    );
    timetableCount += 1;
  }
  console.log(`Added ${timetableCount} timetables`);

  // ------------------------------------------------------------------
  // Leave history for the demo student, using the same sample records
  // as the seed script. A sample pending request is added only when the
  // demo student has no pending request already.
  // ------------------------------------------------------------------
  const demoUser = await User.findOne({ email: 'student@college.edu' }).lean();
  const demoStudent = demoUser?.student
    ? await Student.findById(demoUser.student).lean()
    : null;

  let leaveCount = 0;
  if (demoStudent) {
    const existingLeaves = await LeaveApplication.find({}).select('applicationId').lean();
    const leaveIds = new Set(existingLeaves.map((row) => row.applicationId));
    const pendingCount = await LeaveApplication.countDocuments({
      student: demoStudent._id,
      status: 'pending',
    });

    const today = startOfDay(new Date());
    const leaveStart = (offset) => new Date(today.getTime() + offset * 86400000);
    const demoLeave = (index) =>
      `LV-${String(new Date().getFullYear()).slice(-2)}-${String(1000 + index)}`;
    const facultyNames = ['Dr. Meera Iyer', 'Dr. Kavita Rao'];

    const samples = [
      {
        student: demoStudent._id,
        applicationId: demoLeave(1),
        leaveType: 'medical',
        startDate: leaveStart(-21),
        endDate: leaveStart(-19),
        days: 3,
        reason: 'Viral fever. The doctor advised three days of rest and a follow-up visit.',
        status: 'approved',
        reviewedByName: facultyNames[0],
        reviewedAt: leaveStart(-21),
        remarks: 'Medical certificate checked. Approved by the department office.',
        isSample: true,
        timeline: [
          { action: 'submitted', by: 'student', byName: demoStudent.name, at: leaveStart(-22) },
          {
            action: 'approved',
            by: 'reviewer',
            byName: facultyNames[0],
            at: leaveStart(-21),
            note: 'Medical certificate checked.',
          },
        ],
      },
      {
        student: demoStudent._id,
        applicationId: demoLeave(2),
        leaveType: 'personal',
        startDate: leaveStart(-9),
        endDate: leaveStart(-9),
        days: 1,
        reason: 'Family function at home. Requesting one day of personal leave.',
        status: 'rejected',
        reviewedByName: facultyNames[1],
        reviewedAt: leaveStart(-10),
        remarks: 'The date clashes with internal assessment II. Apply for a later date.',
        isSample: true,
        timeline: [
          { action: 'submitted', by: 'student', byName: demoStudent.name, at: leaveStart(-11) },
          {
            action: 'rejected',
            by: 'reviewer',
            byName: facultyNames[1],
            at: leaveStart(-10),
            note: 'Clash with a scheduled assessment.',
          },
        ],
      },
      {
        student: demoStudent._id,
        applicationId: demoLeave(3),
        leaveType: 'emergency',
        startDate: leaveStart(-31),
        endDate: leaveStart(-30),
        days: 2,
        reason: 'A family emergency needed travel out of town at short notice.',
        status: 'cancelled',
        isSample: true,
        timeline: [
          { action: 'submitted', by: 'student', byName: demoStudent.name, at: leaveStart(-32) },
          {
            action: 'cancelled',
            by: 'student',
            byName: demoStudent.name,
            at: leaveStart(-31),
            note: 'Cancelled by the student before review.',
          },
        ],
      },
      {
        student: demoStudent._id,
        applicationId: demoLeave(4),
        leaveType: 'medical',
        startDate: leaveStart(4),
        endDate: leaveStart(5),
        days: 2,
        reason: 'Scheduled dental procedure. The hospital letter is attached with this request.',
        status: 'pending',
        isSample: true,
        timeline: [
          { action: 'submitted', by: 'student', byName: demoStudent.name, at: new Date() },
        ],
      },
    ];

    const newLeaves = samples.filter(
      (row) =>
        !leaveIds.has(row.applicationId) && (row.status !== 'pending' || pendingCount === 0)
    );
    if (newLeaves.length > 0) {
      await LeaveApplication.insertMany(newLeaves);
    }
    leaveCount = newLeaves.length;
  }
  console.log(`Added ${leaveCount} sample leave applications`);

  console.log('\nBackfill complete. Existing records were kept.');
  await disconnectDB();
  await mongoose.disconnect().catch(() => {});
  process.exit(0);
}

backfill().catch(async (error) => {
  console.error(`Backfill failed: ${error.message}`);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
