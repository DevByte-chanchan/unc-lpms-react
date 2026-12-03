'use strict';

/**
 * BIT324L — Software Engineering: standardized Learning Plan dataset (2nd Semester course).
 * Same shape and standards as hciFoundationData.js:
 *   - 4 COs, 13 ILOs (1 orientation + 3 per CO), Prelim/Midterm/Semifinal/Final weights 20/30/50 per CO
 *   - 16 weeks (4 per CO, 5 contact hours each): Week 1 = 120 min orientation + 180 min regular,
 *     Weeks 2-16 = two topics x 150 min; every week cites at least one Textbook
 *   - 6 TLAs per week (pre-class, in-class, post-class) and 3 assessments per week
 *     (one graded ILO assessment in its CO's weeks, the rest formative)
 * References use string keys; the seeder resolves them to reference_ids. 'unc-handbook' and
 * 'ccs-vmo' are the institutional orientation references shared with the other courses.
 */

const meta = {
  course_no: 'BIT324L',
  course_title: 'Software Engineering',
  short: 'SE',
  credit: '2 LEC, 1 LAB',
  contact_hrs: '2 Hrs Lec, 3 Hrs Lab',
  // Classification: the catalog's (seeders/data/program-of-study, BSIT "(4)Course Grouping").
  classification: 'Professional Courses',
  year_lvl: 'THIRD YEAR',
  cmo: 'CMO No. 25 S. 2015',
  prerequisites_text: 'BIT313L, BIT314L',
  sections: ['BSIT 3A', 'BSIT 3B'],
  previousInstructorEmail: 'kristine.sanlorenzo@unc.edu.ph',
};

const description = `This course introduces the principles, methods, and professional practices of software engineering, the disciplined approach to specifying, designing, building, testing, and maintaining software systems that are reliable, secure, and fit for their purpose.

Students will examine software process models, requirements engineering, architectural and object-oriented design using the Unified Modeling Language (UML), and agile development with Scrum. The course emphasizes clean code, version control, continuous integration, systematic software testing, and quality assurance aligned with international standards such as ISO/IEC/IEEE 29148, ISO/IEC 25010, and ISO/IEC/IEEE 29119.

Working in teams on a semester-long client project, learners produce a Software Requirements Specification, a Software Design Document, working software increments delivered through sprints, and a tested product with complete project documentation. The course prepares students to practice software engineering responsibly, guided by the ACM/IEEE-CS Software Engineering Code of Ethics and the Data Privacy Act of 2012.`;

const courseOutcomes = [
  'CO1: Apply software process models, requirements engineering practices, and professional ethics in defining the scope and specifications of a software project.',
  'CO2: Design the software architecture and detailed system models of a software project using UML, object-oriented design principles, and design patterns.',
  'CO3: Construct working software increments using Scrum, version control, clean code practices, and continuous integration in a collaborative team.',
  'CO4: Evaluate software quality through systematic testing, quality assurance, and project management techniques, and defend the delivered software product.',
];

// CO index (0..3) -> PO alignments [{ po_id, level }] (BSIT POs 1..10)
const poAlignments = [
  [{ po_id: 3, level: 'I' }, { po_id: 4, level: 'E' }, { po_id: 10, level: 'D' }],
  [{ po_id: 1, level: 'I' }, { po_id: 2, level: 'E' }, { po_id: 5, level: 'D' }],
  [{ po_id: 7, level: 'I' }, { po_id: 8, level: 'E' }, { po_id: 5, level: 'D' }],
  [{ po_id: 2, level: 'I' }, { po_id: 9, level: 'E' }, { po_id: 6, level: 'D' }],
];

const ORIENTATION_ILO = {
  coIdx: 0,
  description: "Cite the value and relevance of the University's and the College's VMO as related to the course",
  is_orientation: true,
  assessment_tool: null,
  prelim_weight: 0, midterm_weight: 0, semi_weight: 0, final_weight: 0,
  target: '60', ied_level: 'I', hours: 2, weeks: 0.4,
};

// 13 ILOs (index 0..12): coIdx 0 has 4 (1 orientation + 3 graded), coIdx 1..3 have 3 each
const iloTemplates = [
  ORIENTATION_ILO,
  // CO1 (Prelim)
  {
    coIdx: 0,
    description: 'Distinguish software process models, the software development life cycle, and the activities of requirements engineering.',
    is_orientation: false,
    assessment_tool: 'Objective Type Quiz',
    prelim_weight: 20, midterm_weight: 0, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'I', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 0,
    description: 'Determine functional and non-functional requirements through elicitation techniques and model them as use cases and user stories.',
    is_orientation: false,
    assessment_tool: 'Requirements Elicitation Activity',
    prelim_weight: 30, midterm_weight: 0, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'E', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 0,
    description: 'Propose a Software Requirements Specification (SRS) for a client software project that conforms to ISO/IEC/IEEE 29148 guidelines.',
    is_orientation: false,
    assessment_tool: 'Software Requirements Specification',
    prelim_weight: 50, midterm_weight: 0, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'D', hours: 6, weeks: 1.2,
  },
  // CO2 (Midterm)
  {
    coIdx: 1,
    description: 'Distinguish architectural styles, object-oriented design principles, and common design patterns used in software design.',
    is_orientation: false,
    assessment_tool: 'Objective Type Quiz (Software Design)',
    prelim_weight: 0, midterm_weight: 20, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'I', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 1,
    description: "Determine the structural and behavioral UML models needed to represent a system's design from its requirements.",
    is_orientation: false,
    assessment_tool: 'UML Design Models Document',
    prelim_weight: 0, midterm_weight: 30, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'E', hours: 7, weeks: 1.4,
  },
  {
    coIdx: 1,
    description: 'Propose a Software Design Document (SDD) that justifies the chosen architecture, data design, and design patterns of the project.',
    is_orientation: false,
    assessment_tool: 'Software Design Document Presentation',
    prelim_weight: 0, midterm_weight: 50, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'D', hours: 7, weeks: 1.4,
  },
  // CO3 (Semifinal)
  {
    coIdx: 2,
    description: 'Distinguish agile frameworks, Scrum roles, events, and artifacts, and Git-based team collaboration workflows.',
    is_orientation: false,
    assessment_tool: 'Objective Type Quiz (Agile and Version Control)',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 20, final_weight: 0,
    target: '60', ied_level: 'I', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 2,
    description: 'Determine how to apply clean code, refactoring, code review, and continuous integration practices in a shared code repository.',
    is_orientation: false,
    assessment_tool: 'Sprint Implementation Report',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 30, final_weight: 0,
    target: '60', ied_level: 'E', hours: 7, weeks: 1.4,
  },
  {
    coIdx: 2,
    description: 'Propose a working software increment built through Scrum sprints with traceable backlog items, commits, and automated builds.',
    is_orientation: false,
    assessment_tool: 'Sprint Review Demonstration',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 50, final_weight: 0,
    target: '60', ied_level: 'D', hours: 7, weeks: 1.4,
  },
  // CO4 (Final)
  {
    coIdx: 3,
    description: 'Distinguish software testing levels, test design techniques, software quality attributes, and software metrics.',
    is_orientation: false,
    assessment_tool: 'Objective Type Quiz (Software Testing and Quality)',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 0, final_weight: 20,
    target: '60', ied_level: 'I', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 3,
    description: 'Determine test cases, defect reports, and quality metrics for a software product using black-box and white-box techniques.',
    is_orientation: false,
    assessment_tool: 'Software Test Plan and Test Report',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 0, final_weight: 30,
    target: '60', ied_level: 'E', hours: 7, weeks: 1.4,
  },
  {
    coIdx: 3,
    description: 'Propose a complete, tested software product with its project documentation and defend it before a technical panel.',
    is_orientation: false,
    assessment_tool: 'Final Software Project Defense',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 0, final_weight: 50,
    target: '60', ied_level: 'D', hours: 7, weeks: 1.4,
  },
];

// key -> reference. Textbooks first, then Online Resources, Open Educational Resources, library databases.
const references = [
  // TEXTBOOKS
  { key: 'sommerville', type: 'Textbook', title: 'Software Engineering (10th Edition)', author: 'Ian Sommerville', isbn: '978-0-13-394303-0', link: null, publisher: 'Pearson', publication_year: '2016-01-01', copies: 4 },
  { key: 'pressman', type: 'Textbook', title: "Software Engineering: A Practitioner's Approach (9th Edition)", author: 'Roger S. Pressman & Bruce R. Maxim', isbn: '978-1-260-54800-6', link: null, publisher: 'McGraw-Hill Education', publication_year: '2020-01-01', copies: 3 },
  { key: 'fowler-uml', type: 'Textbook', title: 'UML Distilled: A Brief Guide to the Standard Object Modeling Language (3rd Edition)', author: 'Martin Fowler', isbn: '978-0-321-19368-1', link: null, publisher: 'Addison-Wesley', publication_year: '2003-01-01', copies: 3 },
  { key: 'clean-code', type: 'Textbook', title: 'Clean Code: A Handbook of Agile Software Craftsmanship', author: 'Robert C. Martin', isbn: '978-0-13-235088-4', link: null, publisher: 'Prentice Hall', publication_year: '2008-01-01', copies: 5 },
  { key: 'essential-scrum', type: 'Textbook', title: 'Essential Scrum: A Practical Guide to the Most Popular Agile Process', author: 'Kenneth S. Rubin', isbn: '978-0-13-704329-3', link: null, publisher: 'Addison-Wesley', publication_year: '2012-01-01', copies: 3 },

  // ONLINE RESOURCES
  { key: 'scrum-guide', type: 'Online Resources', title: 'The Scrum Guide: The Definitive Guide to Scrum (2020)', author: 'Ken Schwaber & Jeff Sutherland', isbn: null, link: 'https://scrumguides.org/scrum-guide.html', publisher: 'Scrum.org & Scrum Inc.', publication_year: '2020-01-01', copies: null },
  { key: 'refactoring-guru', type: 'Online Resources', title: 'Design Patterns Catalog and Refactoring Techniques', author: 'Alexander Shvets', isbn: null, link: 'https://refactoring.guru/design-patterns', publisher: 'Refactoring.Guru', publication_year: null, copies: null },
  { key: 'fowler-ci', type: 'Online Resources', title: 'Continuous Integration', author: 'Martin Fowler', isbn: null, link: 'https://martinfowler.com/articles/continuousIntegration.html', publisher: 'martinfowler.com', publication_year: '2024-01-01', copies: null },
  { key: 'github-actions', type: 'Online Resources', title: 'GitHub Actions Documentation: Automating Builds, Tests, and Deployments', author: 'GitHub Documentation Team', isbn: null, link: 'https://docs.github.com/en/actions', publisher: 'GitHub', publication_year: null, copies: null },
  { key: 'owasp-top10', type: 'Online Resources', title: 'OWASP Top 10: The Ten Most Critical Web Application Security Risks', author: 'OWASP Foundation', isbn: null, link: 'https://owasp.org/www-project-top-ten/', publisher: 'OWASP Foundation', publication_year: '2021-01-01', copies: null },
  { key: 'se-code-ethics', type: 'Online Resources', title: 'Software Engineering Code of Ethics and Professional Practice', author: 'ACM/IEEE-CS Joint Task Force on Software Engineering Ethics', isbn: null, link: 'https://www.acm.org/code-of-ethics/software-engineering-code', publisher: 'Association for Computing Machinery', publication_year: '1999-01-01', copies: null },
  { key: 'data-privacy-act', type: 'Online Resources', title: 'Data Privacy Act of 2012 (Republic Act No. 10173) and its Implementing Rules and Regulations', author: 'National Privacy Commission', isbn: null, link: 'https://privacy.gov.ph/data-privacy-act/', publisher: 'National Privacy Commission, Philippines', publication_year: '2012-01-01', copies: null },
  { key: 'twelve-factor', type: 'Online Resources', title: 'The Twelve-Factor App: Methodology for Building Software-as-a-Service Apps', author: 'Adam Wiggins', isbn: null, link: 'https://12factor.net/', publisher: 'Heroku', publication_year: null, copies: null },
  { key: 'c4-model', type: 'Online Resources', title: 'The C4 Model for Visualising Software Architecture', author: 'Simon Brown', isbn: null, link: 'https://c4model.com/', publisher: 'Simon Brown', publication_year: null, copies: null },

  // OPEN EDUCATIONAL RESOURCES
  { key: 'swebok', type: 'Open Educational Resources', title: 'Guide to the Software Engineering Body of Knowledge (SWEBOK Guide) Version 4.0', author: 'IEEE Computer Society', isbn: null, link: 'https://www.computer.org/education/bodies-of-knowledge/software-engineering', publisher: 'IEEE Computer Society', publication_year: '2024-01-01', copies: null },
  { key: 'iso-29148', type: 'Open Educational Resources', title: 'ISO/IEC/IEEE 29148:2018 Systems and Software Engineering — Life Cycle Processes — Requirements Engineering', author: 'International Organization for Standardization', isbn: null, link: 'https://www.iso.org/standard/72089.html', publisher: 'ISO', publication_year: '2018-01-01', copies: null },
  { key: 'omg-uml', type: 'Open Educational Resources', title: 'OMG Unified Modeling Language (UML) Specification Version 2.5.1', author: 'Object Management Group', isbn: null, link: 'https://www.omg.org/spec/UML/2.5.1', publisher: 'Object Management Group', publication_year: '2017-01-01', copies: null },
  { key: 'iso-25010', type: 'Open Educational Resources', title: 'ISO/IEC 25010:2023 Systems and Software Quality Requirements and Evaluation (SQuaRE) — Product Quality Model', author: 'International Organization for Standardization', isbn: null, link: 'https://www.iso.org/standard/78176.html', publisher: 'ISO', publication_year: '2023-01-01', copies: null },
  { key: 'iso-29119', type: 'Open Educational Resources', title: 'ISO/IEC/IEEE 29119-1:2022 Software and Systems Engineering — Software Testing — Part 1: General Concepts', author: 'International Organization for Standardization', isbn: null, link: 'https://www.iso.org/standard/81291.html', publisher: 'ISO', publication_year: '2022-01-01', copies: null },
  { key: 'pro-git', type: 'Open Educational Resources', title: 'Pro Git (2nd Edition)', author: 'Scott Chacon & Ben Straub', isbn: '978-1-4842-0077-3', link: 'https://git-scm.com/book/en/v2', publisher: 'Apress', publication_year: '2014-01-01', copies: null },
  { key: 'mit-6005', type: 'Open Educational Resources', title: 'MIT OpenCourseWare 6.005 Software Construction', author: 'Massachusetts Institute of Technology', isbn: null, link: 'https://ocw.mit.edu/courses/6-005-software-construction-spring-2016/', publisher: 'MIT OpenCourseWare', publication_year: '2016-01-01', copies: null },

  // LIBRARY DATABASES (curated institutional databases, filed as Online Resources)
  { key: 'ieee-tse', type: 'Online Resources', category: 'Subscribed E-Journals', title: 'IEEE Xplore — IEEE Transactions on Software Engineering', author: 'IEEE Computer Society', isbn: null, link: 'https://ieeexplore.ieee.org/xpl/RecentIssue.jsp?punumber=32', publisher: 'IEEE', publication_year: '2025-01-01', copies: null },
  { key: 'acm-tosem', type: 'Online Resources', category: 'Subscribed E-Journals', title: 'ACM Digital Library — ACM Transactions on Software Engineering and Methodology (TOSEM)', author: 'Association for Computing Machinery (ACM SIGSOFT)', isbn: null, link: 'https://dl.acm.org/journal/tosem', publisher: 'ACM', publication_year: '2025-01-01', copies: null },
];

// Every week slice (including both Course Orientation and regular Week 1) cites at least 1 Textbook.
const weeklyReferencePairs = [
  [
    { ref: 'pressman', is_orientation: true },
    { ref: 'unc-handbook', is_orientation: true },
    { ref: 'sommerville', is_orientation: false },
    { ref: 'ccs-vmo', is_orientation: false },
    { ref: 'se-code-ethics', is_orientation: false },
  ],
  ['sommerville', 'swebok'],                       // Week 2: process models
  ['sommerville', 'iso-29148'],                    // Week 3: requirements engineering
  ['pressman', 'iso-29148', 'data-privacy-act'],   // Week 4: SRS and project initiation
  ['pressman', 'c4-model', 'swebok'],              // Week 5: design concepts and architecture
  ['fowler-uml', 'omg-uml'],                       // Week 6: UML modeling
  ['pressman', 'refactoring-guru'],                // Week 7: design principles and patterns
  ['pressman', 'c4-model'],                        // Week 8: data/interface design and SDD
  ['essential-scrum', 'scrum-guide', 'pro-git'],   // Week 9: Scrum and Git
  ['clean-code', 'mit-6005'],                      // Week 10: clean code and refactoring
  ['clean-code', 'fowler-ci', 'github-actions'],   // Week 11: CI/DevOps and sprint tracking
  ['essential-scrum', 'twelve-factor', 'scrum-guide'], // Week 12: reuse, configuration, sprint review
  ['sommerville', 'iso-29119'],                    // Week 13: testing fundamentals and black-box design
  ['pressman', 'iso-29119', 'mit-6005'],           // Week 14: white-box testing and defect management
  ['sommerville', 'iso-25010', 'owasp-top10'],     // Week 15: quality assurance and project management
  ['sommerville', 'twelve-factor', 'se-code-ethics'], // Week 16: evolution, maintenance, and defense
];

const weeklyCurriculum = [
  {
    weekIdx: 0,
    topics: [
      {
        title: 'Course Orientation and VMO Alignment',
        is_orientation: true,
        subtopics: [
          { title: 'University and College VMO, Core Values, and Quality Policy', minutes: 40 },
          { title: 'Course Outline, Course Description, and Classroom Policies', minutes: 45 },
          { title: 'AI Usage Policy and Course Requirements', minutes: 35 },
        ],
      },
      {
        title: 'Introduction to Software Engineering',
        subtopics: [
          { title: 'Nature of Software and Software Engineering as a Discipline', minutes: 30 },
          { title: 'Software Failures, Costs, and the Need for Engineering Discipline', minutes: 30 },
          { title: 'Software Engineering Ethics and the ACM/IEEE-CS Code of Ethics', minutes: 30 },
        ],
      },
      {
        title: 'Software Products and Professional Practice',
        subtopics: [
          { title: 'Generic and Customized Software Products and Application Types', minutes: 30 },
          { title: 'Essential Attributes of Good Software', minutes: 30 },
          { title: 'Roles in a Software Team and Software Engineering Careers', minutes: 30 },
        ],
      },
    ],
  },
  {
    weekIdx: 1,
    topics: [
      {
        title: 'Software Process Models',
        subtopics: [
          { title: 'The Waterfall Model and the V-Model', minutes: 55 },
          { title: 'Incremental Development and Prototyping', minutes: 50 },
          { title: 'The Spiral Model and Risk-Driven Development', minutes: 45 },
        ],
      },
      {
        title: 'Agile Development and Process Improvement',
        subtopics: [
          { title: 'Agile Manifesto Values and Principles', minutes: 45 },
          { title: 'Comparing Plan-Driven and Agile Approaches', minutes: 55 },
          { title: 'Process Assessment and Improvement with CMMI', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 2,
    topics: [
      {
        title: 'Requirements Engineering Fundamentals',
        subtopics: [
          { title: 'Functional and Non-Functional Requirements', minutes: 50 },
          { title: 'Elicitation, Analysis, Validation, and Management Activities', minutes: 55 },
          { title: 'Stakeholder Identification and Analysis', minutes: 45 },
        ],
      },
      {
        title: 'Requirements Elicitation Techniques',
        subtopics: [
          { title: 'Interviews, Questionnaires, and Observation', minutes: 50 },
          { title: 'Workshops, Brainstorming, and Prototyping for Requirements Discovery', minutes: 50 },
          { title: 'Use Cases and User Stories with Acceptance Criteria', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 3,
    topics: [
      {
        title: 'Requirements Specification and Validation',
        subtopics: [
          { title: 'Structure of a Software Requirements Specification (ISO/IEC/IEEE 29148)', minutes: 55 },
          { title: 'Writing Verifiable and Unambiguous Requirements', minutes: 50 },
          { title: 'Requirements Reviews, Traceability Matrix, and Change Management', minutes: 45 },
        ],
      },
      {
        title: 'Software Project Initiation',
        subtopics: [
          { title: 'Project Charter, Scope Statement, and Feasibility Analysis', minutes: 50 },
          { title: 'Effort Estimation with Story Points and Function Points', minutes: 55 },
          { title: 'Data Privacy Act of 2012 Considerations in Requirements', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 4,
    topics: [
      {
        title: 'Software Design Concepts',
        subtopics: [
          { title: 'Abstraction, Modularity, and Information Hiding', minutes: 50 },
          { title: 'Coupling and Cohesion', minutes: 50 },
          { title: 'Design Quality Attributes and Design Reviews', minutes: 50 },
        ],
      },
      {
        title: 'Architectural Design',
        subtopics: [
          { title: 'Architectural Design Decisions and the 4+1 View Model', minutes: 55 },
          { title: 'Layered, Client-Server, MVC, and Microservice Architectural Styles', minutes: 50 },
          { title: 'Documenting Architecture with C4 Diagrams', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 5,
    topics: [
      {
        title: 'UML Structural Modeling',
        subtopics: [
          { title: 'Class Diagrams: Classes, Attributes, Operations, and Associations', minutes: 55 },
          { title: 'Generalization, Aggregation, and Composition', minutes: 45 },
          { title: 'Component and Deployment Diagrams', minutes: 50 },
        ],
      },
      {
        title: 'UML Behavioral Modeling',
        subtopics: [
          { title: 'Use Case Diagrams and Use Case Specifications', minutes: 50 },
          { title: 'Sequence Diagrams for Scenario Modeling', minutes: 55 },
          { title: 'Activity and State Machine Diagrams', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 6,
    topics: [
      {
        title: 'Object-Oriented Design Principles',
        subtopics: [
          { title: 'The SOLID Principles of Object-Oriented Design', minutes: 55 },
          { title: 'DRY, KISS, and YAGNI Design Heuristics', minutes: 45 },
          { title: 'Designing for Testability and Dependency Injection', minutes: 50 },
        ],
      },
      {
        title: 'Software Design Patterns',
        subtopics: [
          { title: 'Creational Patterns: Singleton, Factory Method, and Builder', minutes: 50 },
          { title: 'Structural Patterns: Adapter, Facade, and Composite', minutes: 50 },
          { title: 'Behavioral Patterns: Observer, Strategy, and Command', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 7,
    topics: [
      {
        title: 'Data and Interface Design',
        subtopics: [
          { title: 'Entity-Relationship Modeling and Mapping to Relational Schemas', minutes: 55 },
          { title: 'API and Component Interface Specification', minutes: 50 },
          { title: 'User Interface Design Guidelines for Software Systems', minutes: 45 },
        ],
      },
      {
        title: 'Software Design Documentation',
        subtopics: [
          { title: 'Structure of a Software Design Document (IEEE 1016)', minutes: 50 },
          { title: 'Design Rationale and Trade-Off Analysis', minutes: 50 },
          { title: 'Design Walkthroughs and Peer Review', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 8,
    topics: [
      {
        title: 'Agile Software Development with Scrum',
        subtopics: [
          { title: 'Scrum Roles: Product Owner, Scrum Master, and Developers', minutes: 50 },
          { title: 'Scrum Events: Sprint Planning, Daily Scrum, Sprint Review, and Retrospective', minutes: 55 },
          { title: 'Product Backlog, Sprint Backlog, and the Increment', minutes: 45 },
        ],
      },
      {
        title: 'Version Control with Git',
        subtopics: [
          { title: 'Git Fundamentals: Commits, Branches, and Merges', minutes: 55 },
          { title: 'Branching Strategies: Feature Branches and GitHub Flow', minutes: 50 },
          { title: 'Pull Requests and Resolving Merge Conflicts', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 9,
    topics: [
      {
        title: 'Software Construction and Clean Code',
        subtopics: [
          { title: 'Meaningful Names, Small Functions, and Useful Comments', minutes: 50 },
          { title: 'Coding Standards and Static Analysis with Linters', minutes: 50 },
          { title: 'Error Handling and Defensive Programming', minutes: 50 },
        ],
      },
      {
        title: 'Refactoring and Code Review',
        subtopics: [
          { title: 'Code Smells and Technical Debt', minutes: 50 },
          { title: 'Refactoring Techniques: Extract Method, Rename, and Move', minutes: 55 },
          { title: 'Conducting Effective Code Reviews', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 10,
    topics: [
      {
        title: 'Continuous Integration and DevOps',
        subtopics: [
          { title: 'Build Automation and Dependency Management', minutes: 50 },
          { title: 'Continuous Integration Pipelines with GitHub Actions', minutes: 55 },
          { title: 'DevOps Culture and the Deployment Pipeline', minutes: 45 },
        ],
      },
      {
        title: 'Sprint Execution and Tracking',
        subtopics: [
          { title: 'Sprint Burndown Charts and Team Velocity', minutes: 50 },
          { title: 'Definition of Done and Acceptance Testing', minutes: 50 },
          { title: 'Kanban Boards and Work-in-Progress Limits', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 11,
    topics: [
      {
        title: 'Software Reuse and Configuration Management',
        subtopics: [
          { title: 'Component-Based Reuse, Libraries, and Frameworks', minutes: 50 },
          { title: 'Open-Source Software Licensing Considerations', minutes: 50 },
          { title: 'Configuration Management, Releases, and Semantic Versioning', minutes: 50 },
        ],
      },
      {
        title: 'Sprint Review and Retrospective',
        subtopics: [
          { title: 'Preparing a Sprint Review Demonstration', minutes: 55 },
          { title: 'Stakeholder Feedback and Backlog Refinement', minutes: 50 },
          { title: 'Retrospective Techniques for Continuous Improvement', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 12,
    topics: [
      {
        title: 'Software Testing Fundamentals',
        subtopics: [
          { title: 'Verification, Validation, and the Principles of Testing', minutes: 50 },
          { title: 'Test Levels: Unit, Integration, System, and Acceptance Testing', minutes: 55 },
          { title: 'Test-Driven Development', minutes: 45 },
        ],
      },
      {
        title: 'Black-Box Test Design Techniques',
        subtopics: [
          { title: 'Equivalence Partitioning and Boundary Value Analysis', minutes: 55 },
          { title: 'Decision Table and State Transition Testing', minutes: 50 },
          { title: 'Deriving Test Cases from Use Cases', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 13,
    topics: [
      {
        title: 'White-Box Testing and Test Automation',
        subtopics: [
          { title: 'Statement, Branch, and Path Coverage', minutes: 55 },
          { title: 'Cyclomatic Complexity and Basis Path Testing', minutes: 50 },
          { title: 'Automated Unit Testing with xUnit Frameworks', minutes: 45 },
        ],
      },
      {
        title: 'Defect Management and Test Documentation',
        subtopics: [
          { title: 'Defect Life Cycle, Severity, and Priority', minutes: 50 },
          { title: 'Test Plan and Test Report Structure (ISO/IEC/IEEE 29119)', minutes: 55 },
          { title: 'Regression Testing Strategies', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 14,
    topics: [
      {
        title: 'Software Quality Assurance',
        subtopics: [
          { title: 'The ISO/IEC 25010 Product Quality Model', minutes: 50 },
          { title: 'Software Reviews, Inspections, and Audits', minutes: 50 },
          { title: 'Software Metrics: Size, Complexity, and Defect Density', minutes: 50 },
        ],
      },
      {
        title: 'Software Project Management',
        subtopics: [
          { title: 'Project Planning, Scheduling, and Gantt Charts', minutes: 55 },
          { title: 'Risk Identification, Analysis, and Mitigation', minutes: 50 },
          { title: 'Team Communication and Stakeholder Management', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 15,
    topics: [
      {
        title: 'Software Evolution and Maintenance',
        subtopics: [
          { title: 'Corrective, Adaptive, Perfective, and Preventive Maintenance', minutes: 50 },
          { title: 'Legacy Systems and Software Reengineering', minutes: 50 },
          { title: 'Deployment, User Documentation, and Project Handover', minutes: 50 },
        ],
      },
      {
        title: 'Software Project Defense and Professional Practice',
        subtopics: [
          { title: 'Preparing Technical Presentations and Live Demonstrations', minutes: 55 },
          { title: 'Defending Design and Quality Decisions Before a Panel', minutes: 50 },
          { title: 'Professional Responsibility and Lifelong Learning in Software Engineering', minutes: 45 },
        ],
      },
    ],
  },
];

// iloIdx is 0..12 relative to the offering's 13 ILOs (null for formative)
const weeklyTlasAndAssessments = [
  {
    weekIdx: 0, period: 'p',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, is_orientation: true, name: 'UNC & CCS VMO Documentary Reading', desc: 'Students read the University of Nueva Caceres Student Handbook and CCS VMO materials to understand institutional core values and program outcomes.' },
      { phase: 'preclass', by: 'S', lab: false, is_orientation: false, name: 'Software Failure Case Reading', desc: 'Read a short case study of a well-known software project failure and list the engineering practices that could have prevented it.' },
      { phase: 'inclass', by: 'T', lab: false, is_orientation: true, name: 'Course Orientation & Project-Based Learning Briefing', desc: 'Interactive lecture covering the syllabus, grading system, classroom policies, the semester-long client project, and the institutional AI usage policy.' },
      { phase: 'inclass', by: 'S', lab: true, is_orientation: false, name: 'Software Engineering Ethics Case Discussion', desc: 'Small-group analysis of ethical dilemmas in software projects using the eight principles of the ACM/IEEE-CS Software Engineering Code of Ethics.' },
      { phase: 'postclass', by: 'S', lab: true, is_orientation: true, name: 'VMO and Professional Commitment Reflection', desc: 'Write a one-page reflection connecting UNC core values and the CCS VMO to personal commitments as a future software engineer.' },
      { phase: 'postclass', by: 'S', lab: false, is_orientation: false, name: 'Project Team Formation and Charter Draft', desc: 'Form project teams, assign initial roles, and draft a team working agreement for the semester-long client project.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: null, name: 'VMO & Course Policy Reflection Check', weight: '0', desc: 'Formative check of student understanding of course expectations, academic integrity rules, and VMO alignment.' },
      { tlaIdx: 3, iloIdx: null, name: 'Ethics Case Analysis Worksheet', weight: '0', desc: 'Formative group worksheet applying the Software Engineering Code of Ethics principles to the discussed case.' },
      { tlaIdx: 5, iloIdx: null, name: 'Team Charter Completeness Check', weight: '0', desc: 'Formative review of team roles, communication norms, and working agreements.' },
    ],
  },
  {
    weekIdx: 1, period: 'p',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Sommerville Software Process Chapter Study', desc: 'Read the chapters on software processes and agile development to prepare for the process model comparison.' },
      { phase: 'preclass', by: 'S', lab: false, name: 'Agile Manifesto Reflection Notes', desc: 'Summarize the four values and twelve principles of the Agile Manifesto with an example of each from real projects.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Software Process Models Lecture-Discussion', desc: 'Lecture comparing waterfall, V-model, incremental, spiral, and agile process models with guidance on selecting a model for a project context.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Process Model Selection Workshop', desc: 'Teams analyze three project scenarios and justify the most suitable process model for each based on risk, size, and requirement stability.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Project Process Model Justification', desc: 'Write a short justification of the process model the team will use for its client project.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'CMMI Maturity Levels Summary', desc: 'Prepare a one-page summary of CMMI maturity levels and how organizations use them to improve their processes.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: 1, name: 'Objective Type Quiz', weight: '20', desc: 'Covering software process models, the software development life cycle, and requirements engineering activities.' },
      { tlaIdx: 3, iloIdx: null, name: 'Process Model Scenario Matrix', weight: '0', desc: 'Formative evaluation of the reasoning used to match process models to project scenarios.' },
      { tlaIdx: 4, iloIdx: null, name: 'Process Model Justification Review', weight: '0', desc: 'Formative feedback on the clarity and soundness of the team process model justification.' },
    ],
  },
  {
    weekIdx: 2, period: 'p',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Requirements Engineering Chapter Study', desc: 'Read the chapter on requirements engineering focusing on functional and non-functional requirements and elicitation.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Client Interview Guide Preparation', desc: 'Prepare an interview guide with open-ended questions for the client of the team project.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Requirements Elicitation Techniques Lecture', desc: 'Lecture with examples on interviews, observation, workshops, prototyping, use cases, and user stories with acceptance criteria.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Requirements Elicitation Role-Play Lab', desc: 'Teams conduct a simulated client interview and record functional and non-functional requirements as use cases and user stories.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Use Case and User Story Catalog', desc: 'Compile the elicited requirements into a catalog of use cases and user stories with acceptance criteria.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Stakeholder Map Construction', desc: 'Build a stakeholder map identifying each stakeholder, their interest, and their influence on the project.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 2, name: 'Requirements Elicitation Activity', weight: '30', desc: 'Hands-on elicitation activity producing functional and non-functional requirements modeled as use cases and user stories.' },
      { tlaIdx: 2, iloIdx: null, name: 'Requirement Classification Exercise', weight: '0', desc: 'Formative exercise classifying sample statements as functional or non-functional requirements.' },
      { tlaIdx: 5, iloIdx: null, name: 'Stakeholder Map Review', weight: '0', desc: 'Formative check of stakeholder completeness and interest-influence analysis.' },
    ],
  },
  {
    weekIdx: 3, period: 'p',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'ISO/IEC/IEEE 29148 SRS Template Study', desc: 'Study the recommended structure of a Software Requirements Specification and the characteristics of well-written requirements.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Requirements Traceability Matrix Draft', desc: 'Draft a traceability matrix linking each requirement to its source and planned design element.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Writing Verifiable Requirements Seminar', desc: 'Seminar on removing ambiguity, writing testable requirements, estimating effort, and addressing Data Privacy Act obligations in requirements.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'SRS Writing Studio and Requirements Review', desc: 'Teams write their Software Requirements Specification and conduct a structured peer review against ISO/IEC/IEEE 29148 criteria.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Final Prelim SRS Submission', desc: 'Revise and submit the complete SRS with use cases, non-functional requirements, traceability matrix, and effort estimate.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Peer SRS Review Feedback Log', desc: "Provide structured review comments on another team's SRS focusing on completeness, consistency, and verifiability." },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 3, name: 'Software Requirements Specification', weight: '50', desc: 'A complete SRS for the client project conforming to ISO/IEC/IEEE 29148 with verifiable requirements and traceability.' },
      { tlaIdx: 2, iloIdx: null, name: 'Requirement Quality Rewrite Exercise', weight: '0', desc: 'Formative exercise rewriting ambiguous requirements into verifiable statements.' },
      { tlaIdx: 5, iloIdx: null, name: 'SRS Peer Review Rubric', weight: '0', desc: 'Formative evaluation of the quality of peer review comments.' },
    ],
  },
  {
    weekIdx: 4, period: 'm',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Design Concepts and Architecture Reading', desc: "Read Pressman and Maxim's chapters on design concepts and architectural design." },
      { phase: 'preclass', by: 'S', lab: false, name: 'Architecture Style Comparison Table', desc: 'Prepare a comparison table of layered, client-server, MVC, and microservice styles with their strengths and trade-offs.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Software Design and Architecture Lecture', desc: 'Lecture on abstraction, modularity, coupling and cohesion, architectural views, and documenting architecture with C4 diagrams.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Architecture Sketching Workshop', desc: 'Teams sketch context and container diagrams for their project and discuss coupling and cohesion in their module breakdown.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Project Architecture Draft', desc: 'Document the chosen architectural style of the project with C4 context and container diagrams and a short rationale.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Coupling and Cohesion Code Critique', desc: 'Analyze a provided code sample and identify instances of high coupling and low cohesion with suggested improvements.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: 4, name: 'Objective Type Quiz (Software Design)', weight: '20', desc: 'Covering architectural styles, object-oriented design principles, and design patterns.' },
      { tlaIdx: 3, iloIdx: null, name: 'Architecture Sketch Review', weight: '0', desc: 'Formative feedback on the clarity and correctness of C4 context and container diagrams.' },
      { tlaIdx: 5, iloIdx: null, name: 'Coupling and Cohesion Critique Check', weight: '0', desc: 'Formative check of the accuracy of the code critique.' },
    ],
  },
  {
    weekIdx: 5, period: 'm',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'UML Distilled Class and Sequence Diagram Study', desc: "Read Fowler's chapters on class diagrams, sequence diagrams, and use case diagrams." },
      { phase: 'preclass', by: 'S', lab: true, name: 'Domain Model First Draft', desc: 'Identify candidate classes and associations from the SRS and draft an initial domain model.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'UML Structural and Behavioral Modeling Lecture', desc: 'Lecture and modeling demonstration of class, component, deployment, use case, sequence, activity, and state machine diagrams.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'UML Modeling Laboratory', desc: 'Teams use a UML modeling tool to produce class, sequence, and activity diagrams for the main use cases of their project.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'UML Design Models Package', desc: 'Complete and annotate the structural and behavioral UML models and trace them to the requirements in the SRS.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'State Machine Modeling Exercise', desc: 'Model the life cycle of a key business object of the project as a state machine diagram.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 5, name: 'UML Design Models Document', weight: '30', desc: 'A document of structural and behavioral UML models derived from and traceable to the project requirements.' },
      { tlaIdx: 2, iloIdx: null, name: 'UML Notation Spot-Check', weight: '0', desc: 'Formative exercise identifying notation errors in sample UML diagrams.' },
      { tlaIdx: 5, iloIdx: null, name: 'State Machine Diagram Review', weight: '0', desc: 'Formative check of states, transitions, and guard conditions in the student diagram.' },
    ],
  },
  {
    weekIdx: 6, period: 'm',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'SOLID Principles and Design Patterns Reading', desc: 'Read about the SOLID principles and the catalog of creational, structural, and behavioral design patterns.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Design Pattern Identification in Open-Source Code', desc: 'Find and document two design patterns used in an open-source project repository.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Object-Oriented Design Principles and Patterns Lecture', desc: 'Lecture with code walkthroughs on SOLID, DRY, KISS, YAGNI, dependency injection, and common Gang-of-Four patterns.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Design Pattern Refactoring Lab', desc: 'Students refactor a provided code base by applying the Strategy, Observer, and Factory Method patterns.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Pattern Application in Project Design', desc: 'Identify where design patterns improve the project design and update the class diagrams accordingly.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'SOLID Violation Analysis', desc: 'Analyze code samples that violate SOLID principles and explain how to correct each violation.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: null, name: 'Pattern Refactoring Lab Check', weight: '0', desc: 'Formative inspection of the correctness of applied design patterns in the refactored code.' },
      { tlaIdx: 2, iloIdx: null, name: 'SOLID Principles Diagnostic', weight: '0', desc: 'Formative exercise matching design problems to the SOLID principle each one violates.' },
      { tlaIdx: 4, iloIdx: null, name: 'Project Pattern Usage Review', weight: '0', desc: 'Formative feedback on how well chosen patterns fit the project design problems.' },
    ],
  },
  {
    weekIdx: 7, period: 'm',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'IEEE 1016 Software Design Description Study', desc: 'Study the structure of a software design description and examples of documented design rationale.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Database Schema and API Specification Draft', desc: 'Draft the entity-relationship model, relational schema, and main API endpoints of the project.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Data, Interface, and Design Documentation Seminar', desc: 'Seminar on data design, interface specification, user interface guidelines, and writing design rationale and trade-offs.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Midterm Software Design Document Presentation', desc: 'Teams present and defend their Software Design Document covering architecture, UML models, data design, and design patterns.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Post-Presentation SDD Revision', desc: 'Revise the Software Design Document based on panel feedback and update the traceability matrix.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Midterm Design Retrospective', desc: 'Write a team retrospective on design decisions made and lessons learned before implementation begins.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 6, name: 'Software Design Document Presentation', weight: '50', desc: 'Formal presentation of the Software Design Document justifying the architecture, data design, and design patterns.' },
      { tlaIdx: 2, iloIdx: null, name: 'Design Trade-Off Analysis Exercise', weight: '0', desc: 'Formative exercise comparing two design alternatives against quality attributes.' },
      { tlaIdx: 4, iloIdx: null, name: 'SDD Revision Action Plan Check', weight: '0', desc: "Formative review of the team's plan to address panel feedback." },
    ],
  },
  {
    weekIdx: 8, period: 's',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Scrum Guide and Essential Scrum Reading', desc: 'Read the Scrum Guide and the chapters of Essential Scrum on roles, events, and artifacts.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Git Setup and Repository Initialization', desc: 'Set up Git, create the team repository, and configure branch protection rules for the main branch.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Scrum Framework and Git Workflow Lecture', desc: 'Lecture on Scrum roles, events, and artifacts and demonstration of feature-branch workflow, pull requests, and merge conflict resolution.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Sprint Planning and Backlog Creation Lab', desc: 'Teams convert their requirements into a prioritized product backlog and plan their first sprint in an issue tracker.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'First Sprint Kick-Off and Branching Practice', desc: 'Start the first sprint by creating feature branches and opening pull requests for the first backlog items.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Daily Scrum Log', desc: 'Record daily stand-up updates covering progress, plans, and impediments for the sprint.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: 7, name: 'Objective Type Quiz (Agile and Version Control)', weight: '20', desc: 'Covering agile frameworks, Scrum roles, events, and artifacts, and Git collaboration workflows.' },
      { tlaIdx: 3, iloIdx: null, name: 'Product Backlog Quality Check', weight: '0', desc: 'Formative review of backlog item clarity, estimates, and prioritization.' },
      { tlaIdx: 4, iloIdx: null, name: 'Branching Workflow Check', weight: '0', desc: 'Formative verification of feature branch naming, commits, and pull request use.' },
    ],
  },
  {
    weekIdx: 9, period: 's',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Clean Code Chapter Study', desc: "Read Robert C. Martin's chapters on meaningful names, functions, comments, and error handling." },
      { phase: 'preclass', by: 'S', lab: true, name: 'Linter and Formatter Configuration', desc: 'Configure a linter and code formatter for the project repository and fix the initial warnings.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Clean Code and Refactoring Lecture', desc: 'Lecture with live refactoring of code smells, coding standards, defensive programming, and technical debt management.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Code Review and Refactoring Workshop', desc: "Teams review each other's pull requests using a checklist and refactor flagged code smells." },
      { phase: 'postclass', by: 'S', lab: true, name: 'Sprint Feature Implementation', desc: 'Implement the sprint backlog items following the agreed coding standards and review process.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Technical Debt Register', desc: 'Record identified technical debt items with their impact and planned remediation.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: null, name: 'Code Review Checklist Evaluation', weight: '0', desc: 'Formative evaluation of the depth and usefulness of code review comments.' },
      { tlaIdx: 2, iloIdx: null, name: 'Code Smell Identification Exercise', weight: '0', desc: 'Formative exercise naming code smells and the refactoring that removes each.' },
      { tlaIdx: 5, iloIdx: null, name: 'Technical Debt Register Review', weight: '0', desc: 'Formative check of the completeness and prioritization of recorded technical debt.' },
    ],
  },
  {
    weekIdx: 10, period: 's',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Continuous Integration Article Study', desc: "Read Martin Fowler's article on continuous integration and the GitHub Actions documentation." },
      { phase: 'preclass', by: 'S', lab: true, name: 'Build Script and Automated Test Setup', desc: 'Prepare the build script and a first automated test so the project can be built and tested with one command.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Continuous Integration and Sprint Tracking Lecture', desc: 'Lecture on CI pipelines, DevOps practices, burndown charts, velocity, Definition of Done, and Kanban flow.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'CI Pipeline Implementation Lab', desc: 'Teams create a GitHub Actions workflow that builds, lints, and tests the project on every pull request.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Sprint Implementation Report Compilation', desc: 'Compile the sprint implementation report with backlog progress, commit history, CI results, and code review evidence.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Burndown Chart Analysis', desc: 'Analyze the sprint burndown chart and explain deviations from the ideal line.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 8, name: 'Sprint Implementation Report', weight: '30', desc: 'A report documenting clean code, refactoring, code review, and continuous integration practices applied during the sprint.' },
      { tlaIdx: 2, iloIdx: null, name: 'CI Pipeline Configuration Check', weight: '0', desc: 'Formative verification that the pipeline runs build, lint, and test stages successfully.' },
      { tlaIdx: 5, iloIdx: null, name: 'Burndown Interpretation Check', weight: '0', desc: 'Formative check of the accuracy of the burndown chart analysis.' },
    ],
  },
  {
    weekIdx: 11, period: 's',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Software Reuse and Twelve-Factor App Reading', desc: 'Read about component reuse, open-source licensing, and the Twelve-Factor App methodology.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Release Tagging and Changelog Preparation', desc: 'Tag the sprint release using semantic versioning and prepare a changelog of delivered features.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Reuse, Configuration Management, and Sprint Review Briefing', desc: 'Briefing on reuse, licensing, configuration management, and how to run an effective sprint review and retrospective.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Semifinal Sprint Review Demonstration', desc: 'Teams demonstrate their working software increment to the panel and client, tracing features to backlog items and builds.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Sprint Retrospective and Backlog Refinement', desc: 'Hold a retrospective, record improvement actions, and refine the backlog using stakeholder feedback.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Open-Source License Compliance Check', desc: 'List the third-party libraries used by the project and confirm that their licenses permit the intended use.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 9, name: 'Sprint Review Demonstration', weight: '50', desc: 'Live demonstration of a working software increment with traceable backlog items, commits, and automated builds.' },
      { tlaIdx: 2, iloIdx: null, name: 'Semantic Versioning Exercise', weight: '0', desc: 'Formative exercise assigning correct version numbers to sample release changes.' },
      { tlaIdx: 4, iloIdx: null, name: 'Retrospective Action Plan Review', weight: '0', desc: 'Formative check that retrospective actions are specific and assigned.' },
    ],
  },
  {
    weekIdx: 12, period: 'f',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Software Testing Chapter Study', desc: "Read Sommerville's chapter on software testing and the ISO/IEC/IEEE 29119 testing concepts." },
      { phase: 'preclass', by: 'S', lab: true, name: 'Test Case Template Preparation', desc: 'Prepare a test case template with identifiers, preconditions, steps, expected results, and traceability fields.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Testing Levels and Black-Box Design Lecture', desc: 'Lecture on verification and validation, test levels, test-driven development, equivalence partitioning, boundary values, and decision tables.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Black-Box Test Design Workshop', desc: 'Students derive test cases for project use cases using equivalence partitioning, boundary value analysis, and decision tables.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Project Test Case Suite Draft', desc: 'Draft the black-box test cases for the main project features and link them to requirements.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Test-Driven Development Kata', desc: 'Complete a short coding kata using the red-green-refactor cycle of test-driven development.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: 10, name: 'Objective Type Quiz (Software Testing and Quality)', weight: '20', desc: 'Covering testing levels, test design techniques, software quality attributes, and metrics.' },
      { tlaIdx: 3, iloIdx: null, name: 'Boundary Value Analysis Worksheet', weight: '0', desc: 'Formative worksheet checking correct partitions and boundary values.' },
      { tlaIdx: 4, iloIdx: null, name: 'Test Case Traceability Check', weight: '0', desc: 'Formative check that each test case traces to a requirement.' },
    ],
  },
  {
    weekIdx: 13, period: 'f',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'White-Box Testing and Coverage Reading', desc: 'Read about statement, branch, and path coverage, cyclomatic complexity, and unit testing frameworks.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Unit Test Framework Setup', desc: 'Set up the unit testing framework and coverage tool in the project repository.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'White-Box Testing and Defect Management Lecture', desc: 'Lecture on basis path testing, coverage criteria, defect life cycle, severity versus priority, and test documentation.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Test Execution and Defect Reporting Lab', desc: 'Teams execute their test suite, measure code coverage, and log defects with reproducible steps in the issue tracker.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Software Test Plan and Test Report Compilation', desc: 'Compile the test plan, executed test cases, coverage results, and defect summary into the test report.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Cyclomatic Complexity Calculation Exercise', desc: 'Compute the cyclomatic complexity of selected project functions and derive their basis paths.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 11, name: 'Software Test Plan and Test Report', weight: '30', desc: 'A test plan and report documenting black-box and white-box test cases, coverage, defects, and quality metrics.' },
      { tlaIdx: 2, iloIdx: null, name: 'Defect Report Quality Check', weight: '0', desc: 'Formative check of defect reports for reproducibility, severity, and priority.' },
      { tlaIdx: 5, iloIdx: null, name: 'Basis Path Derivation Review', weight: '0', desc: 'Formative check of computed complexity values and derived basis paths.' },
    ],
  },
  {
    weekIdx: 14, period: 'f',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'ISO/IEC 25010 Quality Model Study', desc: 'Study the product quality characteristics of ISO/IEC 25010 and examples of software quality metrics.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Project Risk Register Update', desc: 'Update the project risk register with likelihood, impact, and mitigation plans for the remaining work.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Quality Assurance and Project Management Lecture', desc: 'Lecture on reviews, inspections, audits, quality metrics, project scheduling, risk management, and stakeholder communication.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Software Inspection Simulation', desc: 'Teams conduct a formal inspection of another team\'s module using defined roles and an inspection checklist.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Quality Metrics Dashboard', desc: 'Prepare a dashboard of project metrics such as defect density, test pass rate, coverage, and velocity.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Project Schedule Variance Analysis', desc: 'Compare the planned and actual schedule and explain the causes of variance.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: null, name: 'Inspection Findings Log Review', weight: '0', desc: 'Formative evaluation of the quality and classification of inspection findings.' },
      { tlaIdx: 2, iloIdx: null, name: 'Quality Characteristic Matching Exercise', weight: '0', desc: 'Formative exercise matching scenarios to ISO/IEC 25010 quality characteristics.' },
      { tlaIdx: 4, iloIdx: null, name: 'Metrics Dashboard Check', weight: '0', desc: 'Formative check of metric definitions and the accuracy of computed values.' },
    ],
  },
  {
    weekIdx: 15, period: 'f',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Software Maintenance and Evolution Reading', desc: 'Read about maintenance types, legacy systems, and preparing a software product for deployment and handover.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Final Release and Documentation Freeze', desc: 'Freeze the final release, user manual, deployment guide, and project documentation package for the defense.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Project Defense Briefing', desc: 'Briefing on defense expectations, presenting quality evidence, and handling technical questions from the panel.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Final Software Project Presentation and Defense', desc: 'Teams present and defend their complete, tested software product and project documentation before a technical panel.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Project Handover Package Submission', desc: 'Submit the source repository, release build, test reports, and user and maintenance documentation to the client.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Course Synthesis and Professional Growth Reflection', desc: 'Write a reflection on personal growth across CO1 to CO4 and plans for continued learning in software engineering.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 12, name: 'Final Software Project Defense', weight: '50', desc: 'Defense of the complete, tested software product with its requirements, design, test, and user documentation.' },
      { tlaIdx: 2, iloIdx: null, name: 'Maintenance Type Classification Exercise', weight: '0', desc: 'Formative exercise classifying change requests by maintenance type.' },
      { tlaIdx: 4, iloIdx: null, name: 'Handover Package Completeness Check', weight: '0', desc: 'Formative verification that all deliverables are included in the handover package.' },
    ],
  },
];

module.exports = {
  meta,
  description,
  courseOutcomes,
  poAlignments,
  iloTemplates,
  references,
  weeklyReferencePairs,
  weeklyCurriculum,
  weeklyTlasAndAssessments,
};
