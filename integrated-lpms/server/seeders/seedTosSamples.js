'use strict';

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../models');
const { writeAssessmentPdf } = require('../utils/tos/pdfGenerator');
const { TOS_UPLOAD_DIR } = require('../controllers/tos/tosAttachmentsController');
const { buildPeriodOutcomes, FIXED_ILO_PERCENTAGES, distributeItems } = require('../services/tos/tosService');

if (!fs.existsSync(TOS_UPLOAD_DIR)) {
  fs.mkdirSync(TOS_UPLOAD_DIR, { recursive: true });
}

async function ensureApprovedOfferingWithCurriculum(t, {
  courseId,
  courseNo,
  courseTitle,
  instructorUserId,
  instructorFacultyId,
  instructorName,
  academicPeriodId = 2,
  schoolYear = '2026-2027',
  semester = '1st Semester',
  approvedAt = new Date('2026-06-10T15:00:00Z'),
  courseDescription,
  coSpecs,
}) {
  const existing = await db.ProgramCourseOffering.findOne({
    where: { course_id: courseId, academic_period_id: academicPeriodId },
    transaction: t,
  });
  if (existing) return existing;

  const offering = await db.ProgramCourseOffering.create({
    course_id: courseId,
    program_id: 1, // BSIT
    dept_id: 3, // SCIS
    academic_period_id: academicPeriodId,
    school_year: schoolYear,
    semester,
    revision_number: 1,
    has_modifications: false,
    is_revision_incremented: false,
    approved_at: approvedAt,
    course_description: courseDescription,
  }, { transaction: t });

  const pcId = Number(offering.pc_offering_id);

  const assignment = await db.CourseOfferingAssignment.create({
    pc_offering_id: pcId,
    course_id: courseId,
    program_id: 1,
    academic_period_id: academicPeriodId,
    course_code: courseNo,
    course_name: courseTitle,
    year_level: 'SECOND YEAR',
    stakeholder_id: instructorUserId,
    faculty_id: instructorFacultyId,
    faculty_name: instructorName,
    contributors: [],
    sections: ['BSIT 2A'],
    status: 'Active',
    date_assigned: new Date('2026-06-01T08:00:00Z'),
    date_submitted: new Date('2026-06-05T09:00:00Z'),
    date_updated: approvedAt,
  }, { transaction: t });

  await db.AssignmentWorkflowLog.bulkCreate([
    { co_assign_id: assignment.co_assign_id, stakeholder_id: '2', actor_user_id: 2, actor_name: 'Kristine San Lorenzo', actor_role: 'PROGRAM_HEAD', action_type: 'ASSIGNED', is_viewed: true, createdAt: new Date('2026-06-01T08:00:00Z') },
    { co_assign_id: assignment.co_assign_id, stakeholder_id: String(instructorUserId), actor_user_id: instructorUserId, actor_name: instructorName, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', is_viewed: true, createdAt: new Date('2026-06-05T09:00:00Z') },
    { co_assign_id: assignment.co_assign_id, stakeholder_id: '3', actor_user_id: 3, actor_name: 'Maria Santos', actor_role: 'LIBRARY_DIRECTOR', action_type: 'ACCEPTED', is_viewed: true, createdAt: new Date('2026-06-07T10:00:00Z') },
    { co_assign_id: assignment.co_assign_id, stakeholder_id: '2', actor_user_id: 2, actor_name: 'Kristine San Lorenzo', actor_role: 'PROGRAM_HEAD', action_type: 'ACCEPTED', is_viewed: true, createdAt: new Date('2026-06-08T14:00:00Z') },
    { co_assign_id: assignment.co_assign_id, stakeholder_id: '5', actor_user_id: 5, actor_name: 'Edrian Lait', actor_role: 'DEAN', action_type: 'ACCEPTED', is_viewed: true, createdAt: approvedAt },
  ], { transaction: t });

  for (let coIdx = 0; coIdx < coSpecs.length; coIdx++) {
    const spec = coSpecs[coIdx];
    const coRow = await db.CourseOutcome.create({
      pc_offering_id: pcId,
      co_description: spec.description,
    }, { transaction: t });

    if (coIdx === 0) {
      await db.IntendedLearningOutcome.create({
        co_id: coRow.co_id,
        description: "Cite the value and relevance of the University's and the College's VMO as related to the course",
        hours: 2,
        weeks: 0.4,
        assessment_tool: null,
        is_orientation: true,
        prelim_weight: 0,
        midterm_weight: 0,
        semi_weight: 0,
        final_weight: 0,
        ied_level: 'I',
      }, { transaction: t });
    }

    const weightsKey = ['prelim_weight', 'midterm_weight', 'semi_weight', 'final_weight'][coIdx] || 'midterm_weight';
    for (let i = 0; i < spec.ilos.length; i++) {
      const ilo = spec.ilos[i];
      await db.IntendedLearningOutcome.create({
        co_id: coRow.co_id,
        description: ilo.description,
        hours: ilo.hours,
        weeks: Number((ilo.hours / 5).toFixed(2)),
        assessment_tool: ilo.assessmentTool,
        is_orientation: false,
        prelim_weight: weightsKey === 'prelim_weight' ? FIXED_ILO_PERCENTAGES[i] : 0,
        midterm_weight: weightsKey === 'midterm_weight' ? FIXED_ILO_PERCENTAGES[i] : 0,
        semi_weight: weightsKey === 'semi_weight' ? FIXED_ILO_PERCENTAGES[i] : 0,
        final_weight: weightsKey === 'final_weight' ? FIXED_ILO_PERCENTAGES[i] : 0,
        target: '90% of students will score at least 60%',
        ied_level: i === 0 ? 'I' : i === 1 ? 'E' : 'D',
      }, { transaction: t });
    }

    // Create 4 Weeks + Topics/Subtopics for LP topic derivation
    for (let w = 0; w < 4; w++) {
      const wk = await db.Week.create({ co_id: coRow.co_id, hours: 5.0 }, { transaction: t });
      const topicSpec = spec.topics[w % spec.topics.length];
      if (topicSpec) {
        const topic = await db.Topic.create({
          course_id: courseId,
          title: topicSpec.title,
        }, { transaction: t });
        for (let sIdx = 0; sIdx < topicSpec.subtopics.length; sIdx++) {
          await db.Subtopic.create({
            week_id: wk.week_id,
            topic_id: topic.topic_id,
            title: topicSpec.subtopics[sIdx],
            sequence_order: sIdx + 1,
            is_orientation: false,
            estimated_minutes: 60,
          }, { transaction: t });
        }
      }
    }
  }

  return offering;
}

async function seedTosAssessmentBundle(t, {
  pcOfferingId,
  courseCode,
  courseName,
  examPeriod = 'Midterm',
  totalItemsPerCo = 30,
  status = 'approved',
  assessmentName = 'Midterm Examination',
  submittedAt = null,
  returnedAt = null,
  approvedAt = null,
  returnCount = 0,
  returnDates = [],
  submittedByUserId = null,
  reviewedByUserId = null,
  reviewedByRole = null,
  reviewedByName = null,
  seedContent = true,
  seedAlignment = false,
  seedHistoryComments = [],
}) {
  const existing = await db.TosStatus.findOne({
    where: { pc_offering_id: pcOfferingId, exam_period: examPeriod },
    transaction: t,
  });
  if (existing) return existing;

  const statusRow = await db.TosStatus.create({
    pc_offering_id: pcOfferingId,
    exam_period: examPeriod,
    assessment_name: assessmentName,
    status,
    submitted_at: submittedAt,
    returned_at: returnedAt,
    approved_at: approvedAt,
    return_count: returnCount,
    return_dates: JSON.stringify(returnDates),
    submitted_by_user_id: submittedByUserId,
    reviewed_by_user_id: reviewedByUserId,
    reviewed_by_role: reviewedByRole,
    reviewed_by_name: reviewedByName,
  }, { transaction: t });

  // Load CO1-CO2 (or CO3-CO4) for this offering using transaction-safe queries
  const allCos = await db.CourseOutcome.findAll({
    where: { pc_offering_id: pcOfferingId },
    include: [
      { model: db.IntendedLearningOutcome, as: 'ilos', where: { is_orientation: false }, required: false },
      {
        model: db.Week,
        as: 'weeks',
        required: false,
        include: [
          {
            model: db.Subtopic,
            as: 'subtopics',
            where: { is_orientation: false },
            required: false,
            include: [{ model: db.Topic, as: 'topic', attributes: ['title'] }],
          },
        ],
      },
    ],
    order: [['co_id', 'ASC']],
    transaction: t,
  });

  const targetIndices = examPeriod === 'Finals' ? [2, 3] : [0, 1];
  const scopedCos = allCos.filter((_, idx) => targetIndices.includes(idx));

  for (let cIdx = 0; cIdx < scopedCos.length; cIdx++) {
    const coRow = scopedCos[cIdx];
    const coCode = `CO${targetIndices[cIdx] + 1}`;
    const sortedIlos = [...(coRow.ilos || [])].sort((a, b) => Number(a.ilo_id) - Number(b.ilo_id));
    const totalCoWeekHours = (coRow.weeks || []).reduce((s, w) => s + (Number(w.hours) || 0), 0);
    const defaultIloHours = sortedIlos.length > 0 && totalCoWeekHours > 0
      ? Number((totalCoWeekHours / sortedIlos.length).toFixed(1))
      : 6;
    const hoursList = sortedIlos.map((iloRow) => (
      iloRow.hours != null && Number(iloRow.hours) > 0 ? Number(iloRow.hours) : defaultIloHours
    ));
    const pcts = sortedIlos.map((_, i) => FIXED_ILO_PERCENTAGES[i] ?? Math.round(100 / Math.max(1, sortedIlos.length)));
    const iloCounts = distributeItems(totalItemsPerCo, hoursList, pcts);

    await db.TosOutcomeConfig.create({
      pc_offering_id: pcOfferingId,
      co_id: coRow.co_id,
      exam_period: examPeriod,
      total_items: totalItemsPerCo,
    }, { transaction: t });

    const topicTitles = [...new Set(
      (coRow.weeks || []).flatMap((w) => (w.subtopics || []).map((s) => s.topic?.title || s.title)).filter(Boolean)
    )];

    for (let iIdx = 0; iIdx < sortedIlos.length; iIdx++) {
      const iloRow = sortedIlos[iIdx];
      const iloPts = iloCounts[iIdx] || 6;
      const iloNum = iIdx + 1;

      await db.TosIloConfig.create({
        pc_offering_id: pcOfferingId,
        ilo_id: iloRow.ilo_id,
        exam_period: examPeriod,
        items: iloPts,
      }, { transaction: t });

      if (!seedContent) continue;

      const isObj = iloNum === 1;
      const levels = iloNum === 1
        ? ['Remembering', 'Understanding']
        : iloNum === 2
          ? ['Applying', 'Analyzing']
          : ['Evaluating', 'Creating'];
      const splitA = Math.ceil(iloPts / 2);
      const splitB = Math.max(1, iloPts - splitA);

      if (iloNum === 1) {
        // Seed in-app objective questions (Multiple Choice + True/False)
        for (let q = 0; q < iloPts; q++) {
          const isRem = q < splitA;
          const topicFocus = topicTitles[q % Math.max(1, topicTitles.length)] || courseName;
          await db.TosAssessmentItem.create({
            pc_offering_id: pcOfferingId,
            exam_period: examPeriod,
            ilo_id: iloRow.ilo_id,
            attachment_id: null,
            source: 'builder',
            item_type: isRem ? 'multiple_choice' : 'true_false',
            details_json: JSON.stringify(
              isRem
                ? {
                  sortOrder: q,
                  choices: [
                    `Core principle of ${topicFocus} directly supporting ${coCode}.`,
                    'An unrelated legacy administrative process.',
                    'An optional visual formatting convention only.',
                    'A deprecated hardware macro outside course scope.',
                  ],
                  answerKey: 'A',
                }
                : {
                  sortOrder: q,
                  answerKey: 'True',
                  tfModified: false,
                }
            ),
            instruction: isRem
              ? `Which option accurately identifies the foundational role of ${topicFocus} in ${courseName}?`
              : `True or False: Understanding ${topicFocus} is essential to achieving ${coCode} in ${courseName}.`,
            points: 1,
            span: 1,
            cognitive_level: isRem ? levels[0] : levels[1],
          }, { transaction: t });
        }
      } else {
        // Seed uploaded assessment PDF + mapped point rows (verifiable in DocumentViewer & AI Alignment)
        const rowsSpec = [
          { ref: `${coCode} ILO${iloNum} Part A (${levels[0]})`, points: splitA, cognitiveLevel: levels[0] },
          { ref: `${coCode} ILO${iloNum} Part B (${levels[1]})`, points: splitB, cognitiveLevel: levels[1] },
        ];
        const safeFile = `seed-${pcOfferingId}-${examPeriod.toLowerCase()}-${coCode.toLowerCase()}-ilo${iloNum}.pdf`;
        const fullDiskPath = path.join(TOS_UPLOAD_DIR, safeFile);
        const bytes = writeAssessmentPdf(fullDiskPath, {
          courseCode,
          courseName,
          examPeriod,
          co: coCode,
          coDescription: coRow.co_description,
          iloNumber: iloNum,
          iloDescription: iloRow.description,
          assessmentTool: iloRow.assessment_tool || 'Rubric-Based Assessment',
          topicsRaw: topicTitles,
          type: isObj ? 'objective' : 'non-objective',
          rowsToCreate: rowsSpec,
        });

        const att = await db.TosIloAttachment.create({
          pc_offering_id: pcOfferingId,
          exam_period: examPeriod,
          ilo_id: iloRow.ilo_id,
          filename: `${courseCode}_${examPeriod}_${coCode}_ILO${iloNum}_Assessment.pdf`,
          filepath: safeFile,
          type: isObj ? 'objective' : 'non-objective',
          role: 'assessment',
          size: bytes,
          uploaded_by_user_id: submittedByUserId,
        }, { transaction: t });

        for (let rIdx = 0; rIdx < rowsSpec.length; rIdx++) {
          await db.TosAssessmentItem.create({
            pc_offering_id: pcOfferingId,
            exam_period: examPeriod,
            ilo_id: iloRow.ilo_id,
            attachment_id: att.id,
            source: 'file',
            item_type: null,
            details_json: JSON.stringify({ sortOrder: rIdx }),
            instruction: rowsSpec[rIdx].ref,
            points: rowsSpec[rIdx].points,
            span: 1,
            cognitive_level: rowsSpec[rIdx].cognitiveLevel,
          }, { transaction: t });
        }
      }

      if (seedAlignment) {
        const alignPayload = {
          model: 'pre-submit-verified',
          source: 'pre-submit',
          overallStatus: 'aligned',
          summary: `${coCode} ILO${iloNum} aligns with COAEP tool (${iloRow.assessment_tool || 'Assessment'}), LP topics, and Bloom's cognitive levels (${levels.join(', ')}).`,
          categories: { co: 'aligned', ilo: 'aligned', topics: 'aligned', coaep: 'aligned', bloom: 'aligned', scoring: 'aligned' },
          categoryNotes: {
            co: `Matches ${coCode} scope.`,
            ilo: `Directly assesses ILO${iloNum}.`,
            topics: 'Covers approved Learning Plan topics.',
            coaep: `Matches COAEP format "${iloRow.assessment_tool || 'Assessment'}".`,
            bloom: `Strictly within ${levels.join(', ')}.`,
            scoring: `${iloPts} / ${iloPts} pts allocated accurately.`,
          },
          findings: [],
          checkedAt: (submittedAt || new Date()).toISOString(),
        };
        await db.TosAlignmentResult.create({
          pc_offering_id: pcOfferingId,
          exam_period: examPeriod,
          ilo_id: iloRow.ilo_id,
          scope: 'ilo',
          attachment_id: null,
          content_hash: 'pre-submit',
          overall_status: 'aligned',
          result_json: JSON.stringify(alignPayload),
        }, { transaction: t });
      }
    }
  }

  for (const c of seedHistoryComments) {
    await db.TosComment.create({
      pc_offering_id: pcOfferingId,
      exam_period: examPeriod,
      co: c.co || 'CO1',
      ilo: c.ilo || 'ILO2',
      cognitive_level: c.cognitiveLevel || 'Applying',
      item_number: c.itemNumber || 'Part A',
      type: c.type || 'Alignment',
      body: c.body,
      resolved: Boolean(c.resolved),
      return_number: Number(c.returnNumber || 1),
      author_user_id: c.authorUserId || reviewedByUserId,
      author_name: c.authorName || reviewedByName,
      author_role: c.authorRole || reviewedByRole,
    }, { transaction: t });
  }

  return statusRow;
}

async function seedTosSamples(transaction = null) {
  const run = async (t) => {
    const existingTos = await db.TosStatus.count({ transaction: t });
    if (existingTos > 0) {
      console.log('[db:seed:tos] TOS sample records already seeded (idempotent check passed).');
      return { skipped: true };
    }

    // 1. Seed FormSetting for TOS Export header
    await db.FormSetting.bulkCreate([
      {
        form_key: 'tos',
        doc_control_no: 'UNC-FM-VPAA-06',
        revision_no: '01',
        effectivity: 'June 2026',
        updated_by_name: 'Carlos Garcia',
      },
    ], { transaction: t, ignoreDuplicates: true });

    // 2. Link Instructor login for already-seeded SCIS faculty Juan Dela Cruz (Regular Instructor -> Program Head flow)
    let juanUser = await db.User.findOne({ where: { email: 'juan.delacruz@unc.edu.ph' }, transaction: t });
    if (!juanUser) {
      const hash = await bcrypt.hash('12345678', 10);
      juanUser = await db.User.create({
        name: 'Juan Dela Cruz',
        email: 'juan.delacruz@unc.edu.ph',
        password_hash: hash,
        role: 'Instructor',
        roles: ['Instructor'],
        active_role: 'Instructor',
        faculty_id: 4,
        status: 'Active',
        is_active: true,
      }, { transaction: t });
    }

    // 3. Seed approved BIT205 offering in active term (SY 2026-2027) for Regular Instructor Juan Dela Cruz -> Program Head Kristine
    const bit205Offering = await ensureApprovedOfferingWithCurriculum(t, {
      courseId: 7,
      courseNo: 'BIT205',
      courseTitle: 'Data Structures and Algorithms',
      instructorUserId: juanUser.user_id,
      instructorFacultyId: 4,
      instructorName: 'Juan Dela Cruz',
      courseDescription: 'Covers linear and non-linear data structures, algorithm complexity analysis, recursion, trees, graphs, sorting, and searching techniques.',
      coSpecs: [
        {
          description: 'CO1: Analyze algorithm time and space complexity and apply linear data structures to solve computational problems.',
          ilos: [
            { description: 'Identify asymptotic notations and properties of arrays, linked lists, stacks, and queues.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: 'Implement stack and queue operations to process real-world sequential workflows.', hours: 6, assessmentTool: 'Practical Coding Lab' },
            { description: 'Evaluate memory and runtime trade-offs across linear data structures for a given specification.', hours: 6, assessmentTool: 'Algorithm Benchmark Report' },
          ],
          topics: [
            { title: 'Asymptotic Complexity & Big-O Analysis', subtopics: ['Best, Average, and Worst-Case Growth', 'Recurrence Relations'] },
            { title: 'Arrays & Linked Lists', subtopics: ['Singly and Doubly Linked Lists', 'Memory Layout & Pointer Traversal'] },
            { title: 'Stacks & Queues', subtopics: ['LIFO/FIFO Applications', 'Circular and Priority Queues'] },
          ],
        },
        {
          description: 'CO2: Design hierarchical tree structures and hashing schemes for efficient search and retrieval.',
          ilos: [
            { description: 'Explain binary trees, BST invariants, AVL balancing, and hash collision strategies.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: 'Construct balanced binary search trees and open-addressing hash tables.', hours: 7, assessmentTool: 'Tree & Hash Implementation Task' },
            { description: 'Design an indexed retrieval module selecting optimal tree and hashing structures.', hours: 7, assessmentTool: 'Mini Indexing Project' },
          ],
          topics: [
            { title: 'Binary Trees & Traversals', subtopics: ['In-order, Pre-order, Post-order', 'Expression Trees'] },
            { title: 'Balanced Search Trees', subtopics: ['BST Insertion & Deletion', 'AVL Rotations'] },
            { title: 'Hashing & Collision Resolution', subtopics: ['Hash Functions', 'Chaining vs Linear Probing'] },
          ],
        },
        {
          description: 'CO3: Apply graph representations and traversal algorithms to model networked systems.',
          ilos: [
            { description: 'Distinguish directed, undirected, weighted graphs and adjacency representations.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: 'Implement BFS, DFS, and shortest-path algorithms on weighted networks.', hours: 7, assessmentTool: 'Graph Traversal Lab' },
            { description: 'Design a route optimization prototype using Dijkstra and minimum spanning trees.', hours: 7, assessmentTool: 'Network Routing Project' },
          ],
          topics: [
            { title: 'Graph Representations & Traversals', subtopics: ['Adjacency Matrix vs List', 'BFS & DFS'] },
            { title: 'Shortest Paths & MST', subtopics: ['Dijkstra Algorithm', 'Kruskal & Prim MST'] },
          ],
        },
        {
          description: 'CO4: Synthesize sorting, searching, and dynamic programming strategies for complex problem solving.',
          ilos: [
            { description: 'Compare divide-and-conquer sorting algorithms and dynamic programming principles.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: 'Analyze recursive and memoized solutions for combinatorial optimization tasks.', hours: 7, assessmentTool: 'Optimization Case Analysis' },
            { description: 'Create an end-to-end algorithmic solution demonstrating optimal time-space performance.', hours: 7, assessmentTool: 'Capstone Algorithm Defense' },
          ],
          topics: [
            { title: 'Sorting & Divide-and-Conquer', subtopics: ['Merge Sort & Quick Sort', 'Heap Sort'] },
            { title: 'Greedy & Dynamic Programming', subtopics: ['Memoization vs Tabulation', 'Knapsack & Scheduling'] },
          ],
        },
      ],
    });

    // Seed BIT205 Midterm TOS as PENDING (ready for Program Head Kristine San Lorenzo!)
    await seedTosAssessmentBundle(t, {
      pcOfferingId: bit205Offering.pc_offering_id,
      courseCode: 'BIT205',
      courseName: 'Data Structures and Algorithms',
      examPeriod: 'Midterm',
      totalItemsPerCo: 30,
      status: 'pending',
      assessmentName: 'Midterm Examination — Data Structures & Trees',
      submittedAt: new Date('2026-08-12T09:30:00Z'),
      submittedByUserId: juanUser.user_id,
      seedContent: true,
      seedAlignment: true,
    });

    // 4. Seed approved BIT202 offering in active term (SY 2026-2027) for Program Head Kristine -> escalates to Dean Edrian Lait!
    const bit202Offering = await ensureApprovedOfferingWithCurriculum(t, {
      courseId: 4,
      courseNo: 'BIT202',
      courseTitle: 'Software Engineering',
      instructorUserId: 2, // Kristine San Lorenzo (Program Head + Instructor)
      instructorFacultyId: 2,
      instructorName: 'Kristine San Lorenzo',
      courseDescription: 'Covers software process models, agile methodologies, requirements engineering, UML architecture modeling, verification, and deployment.',
      coSpecs: [
        {
          description: 'CO1: Apply software engineering process models and agile project practices to plan software systems.',
          ilos: [
            { description: 'Identify core SDLC models, Agile Manifesto values, and Scrum artifacts.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: 'Apply requirements elicitation techniques to draft structured user stories and SRS.', hours: 6, assessmentTool: 'SRS Specification Document' },
            { description: 'Design a sprint release plan with risk mitigation and effort estimation.', hours: 6, assessmentTool: 'Agile Project Plan Defense' },
          ],
          topics: [
            { title: 'Software Process Models & Agile Scrum', subtopics: ['Waterfall vs Iterative vs Scrum', 'Sprint Ceremonies & Backlogs'] },
            { title: 'Requirements Engineering', subtopics: ['Functional & Non-Functional Requirements', 'SRS Documentation'] },
          ],
        },
        {
          description: 'CO2: Construct UML architectural models and modular component designs adhering to quality standards.',
          ilos: [
            { description: 'Explain UML structural and behavioral diagrams and architectural styles.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: 'Create class, sequence, and deployment diagrams for a multi-tier application.', hours: 7, assessmentTool: 'UML Design Diagram Package' },
            { description: 'Evaluate architectural trade-offs for maintainability, scalability, and security.', hours: 7, assessmentTool: 'Architecture Design Review' },
          ],
          topics: [
            { title: 'System Modeling with UML', subtopics: ['Use Case & Sequence Diagrams', 'Class & Component Diagrams'] },
            { title: 'Software Architecture Patterns', subtopics: ['Layered, MVC, and Microservices', 'Quality Attributes'] },
          ],
        },
        {
          description: 'CO3: Execute software verification, automated testing, and quality assurance workflows.',
          ilos: [
            { description: 'Distinguish unit, integration, regression, and acceptance testing methods.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: 'Develop test cases and automated test suites achieving high branch coverage.', hours: 7, assessmentTool: 'QA Test Suite Lab' },
            { description: 'Audit software defects and justify quality metrics for release readiness.', hours: 7, assessmentTool: 'QA Audit Report' },
          ],
          topics: [
            { title: 'Verification & Validation', subtopics: ['Black-Box vs White-Box Testing', 'Test-Driven Development'] },
          ],
        },
        {
          description: 'CO4: Manage software configuration, CI/CD deployment, and post-release maintenance.',
          ilos: [
            { description: 'Describe Git branching strategies, CI/CD pipelines, and maintenance categories.', hours: 6, assessmentTool: 'Objective Type Quiz' },
            { description: 'Configure automated build and deployment workflows for a web application.', hours: 7, assessmentTool: 'CI/CD Pipeline Exercise' },
            { description: 'Defend a production-ready software release package with documentation.', hours: 7, assessmentTool: 'Final Software Release Defense' },
          ],
          topics: [
            { title: 'DevOps, Configuration & Maintenance', subtopics: ['Release Management', 'CI/CD Automation'] },
          ],
        },
      ],
    });

    // Seed BIT202 Midterm TOS as PENDING (Kristine is PH -> escalates to Dean Edrian Lait!)
    await seedTosAssessmentBundle(t, {
      pcOfferingId: bit202Offering.pc_offering_id,
      courseCode: 'BIT202',
      courseName: 'Software Engineering',
      examPeriod: 'Midterm',
      totalItemsPerCo: 30,
      status: 'pending',
      assessmentName: 'Midterm Examination — Software Process & UML Design',
      submittedAt: new Date('2026-08-13T10:15:00Z'),
      submittedByUserId: 2,
      seedContent: true,
      seedAlignment: true,
    });

    // 5. Seed existing BIT313L Offering #1 (SY 2025-2026 Closed, Approved LP) as APPROVED Midterm TOS with real History Log
    const bit313Past = await db.ProgramCourseOffering.findByPk(1, { transaction: t });
    if (bit313Past && bit313Past.approved_at) {
      await seedTosAssessmentBundle(t, {
        pcOfferingId: 1,
        courseCode: 'BIT313L',
        courseName: 'Human and Computer Interaction',
        examPeriod: 'Midterm',
        totalItemsPerCo: 30,
        status: 'approved',
        assessmentName: 'Midterm Examination — HCI Principles & UCD',
        submittedAt: new Date('2025-08-10T09:00:00Z'),
        returnedAt: new Date('2025-08-12T14:00:00Z'),
        approvedAt: new Date('2025-08-15T16:30:00Z'),
        returnCount: 1,
        returnDates: ['2025-08-12T14:00:00.000Z'],
        submittedByUserId: 2,
        reviewedByUserId: 5,
        reviewedByRole: 'Dean',
        reviewedByName: 'Edrian Lait',
        seedContent: true,
        seedAlignment: true,
        seedHistoryComments: [
          {
            co: 'CO1',
            ilo: 'ILO2',
            cognitiveLevel: 'Applying',
            itemNumber: 'Part A',
            type: 'Bloom Alignment',
            body: 'Clarify the UI heuristic checklist scoring rubric criteria so Applying and Analyzing point splits are explicit.',
            resolved: true,
            returnNumber: 1,
            authorUserId: 5,
            authorName: 'Edrian Lait',
            authorRole: 'Dean',
          },
          {
            co: 'CO2',
            ilo: 'ILO3',
            cognitiveLevel: 'Creating',
            itemNumber: 'Part B',
            type: 'COAEP Format',
            body: 'Include explicit ISO 9241-210 UCD deliverables in the wireframe presentation rubric.',
            resolved: true,
            returnNumber: 1,
            authorUserId: 5,
            authorName: 'Edrian Lait',
            authorRole: 'Dean',
          },
        ],
      });
    }

    // 6. Seed existing BIT213L (OOP) offerings: Rev 1 (Past Approved) -> Approved TOS; Rev 2 (Active Approved LP) -> Draft TOS
    const oopOfferings = await db.ProgramCourseOffering.findAll({
      where: { course_id: 3 },
      order: [['revision_number', 'ASC']],
      transaction: t,
    });
    const oopRev1 = oopOfferings.find((o) => Number(o.revision_number) === 1);
    const oopRev2 = oopOfferings.find((o) => Number(o.revision_number) === 2);

    if (oopRev1 && oopRev1.approved_at) {
      await seedTosAssessmentBundle(t, {
        pcOfferingId: oopRev1.pc_offering_id,
        courseCode: 'BIT213L',
        courseName: 'Object-Oriented Programming',
        examPeriod: 'Midterm',
        totalItemsPerCo: 30,
        status: 'approved',
        assessmentName: 'Midterm Examination — OOP Pillars & Interfaces',
        submittedAt: new Date('2025-08-08T10:00:00Z'),
        approvedAt: new Date('2025-08-14T11:20:00Z'),
        returnCount: 0,
        returnDates: [],
        submittedByUserId: 2,
        reviewedByUserId: 5,
        reviewedByRole: 'Dean',
        reviewedByName: 'Edrian Lait',
        seedContent: true,
        seedAlignment: true,
      });
    }

    if (oopRev2 && oopRev2.approved_at) {
      await seedTosAssessmentBundle(t, {
        pcOfferingId: oopRev2.pc_offering_id,
        courseCode: 'BIT213L',
        courseName: 'Object-Oriented Programming',
        examPeriod: 'Midterm',
        totalItemsPerCo: 30,
        status: 'draft',
        assessmentName: 'Midterm Examination — OOP & Polymorphism',
        submittedByUserId: 2,
        seedContent: false,
        seedAlignment: false,
      });
    }

    console.log('[db:seed:tos] Seeded TOS samples (BIT205 Pending for PH Kristine, BIT202 Pending escalated to Dean Edrian, BIT213L Rev2 Draft for Kristine, BIT313L & BIT213L Rev1 Approved w/ History Log).');
    return { skipped: false };
  };

  if (transaction) {
    return run(transaction);
  }
  return db.sequelize.transaction(run);
}

module.exports = { seedTosSamples };
