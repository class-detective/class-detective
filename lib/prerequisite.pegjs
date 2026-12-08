
{
  function combine(type, requirements) {
    if (requirements.length === 1) {
      return requirements[0];
    }

    return { type, requirements };
  }

  function course(subject, number) {
    return {
      type: "COURSE",
      subject: (subject || "").toUpperCase(),
      courseNumber: number.toUpperCase()
    };
  }

  function review(description) {
    return { type: "REVIEW", description };
  }

  // Apply a subject to every course inside a grouped requirement.
  function applySubject(node, subject) {
    if (!node) return node;

    if (node.type === "COURSE") {
      return {
        ...node,
        subject: subject.toUpperCase()
      };
    }

    if (node.type === "AND" || node.type === "OR") {
      return {
        ...node,
        requirements: node.requirements.map(
          requirement => applySubject(requirement, subject)
        )
      };
    }

    if (node.type === "CONCURRENT") {
      return {
        ...node,
        requirement: applySubject(node.requirement, subject)
      };
    }

    return node;
  }
}

Start
  = _ requirement:Expression _ {
      return requirement;
    }

Expression
  = first:AndExpression rest:(_ "or"i _ next:AndExpression {
      return next;
    })* {
      return combine("OR", [first, ...rest]);
    }

AndExpression
  = first:Primary rest:(_ "and"i _ next:Primary {
      return next;
    })* {
      return combine("AND", [first, ...rest]);
    }


Primary
  = value:(
      "(" _ requirement:Expression _ ")" {
        return requirement;
      }
      / Atom
    )
    concurrent:(
      _ "(" _ "or"i _ "concurrent"i _ ")" {
        return true;
      }
      / _ "concurrent"i {
        return true;
      }
    )?
    {
      if (concurrent) {
        return {
          type: "CONCURRENT",
          requirement: value
        };
      }

      return value;
    }


Atom
  = "consent"i {
      return { type: "CONSENT" };
    }
  / "sophomore_standing"i {
      return {
        type: "STANDING",
        level: "SOPHOMORE"
      };
    }
  / "junior_standing"i {
      return {
        type: "STANDING",
        level: "JUNIOR"
      };
    }
  / "senior_standing"i {
      return {
        type: "STANDING",
        level: "SENIOR"
      };
    }
  / "graduate_standing"i {
      return {
        type: "STANDING",
        level: "GRADUATE"
      };
    }
  / "sophomore"i {
      return {
        type: "STANDING",
        level: "SOPHOMORE"
      };
    }
  / "junior"i {
      return {
        type: "STANDING",
        level: "JUNIOR"
      };
    }
  / "senior"i {
      return {
        type: "STANDING",
        level: "SENIOR"
      };
    }
  / "graduate"i {
      return {
        type: "STANDING",
        level: "GRADUATE"
      };
    }
  / "any_110_alpha"i {
      return review("Any 110 (Alpha) course");
    }
  / "aggregate_requirement"i {
      return review("Aggregate course requirement");
    }
  / marker:ReviewMarker {
      return review(marker);
    }

  // A subject followed by a parenthesized group:
  // CHEM (131 AND 151 AND 161)
  / subject:Subject _ "(" _ requirement:Expression _ ")" {
      return applySubject(requirement, subject);
    }

  // Slash-separated courses without an explicit subject:
  // 171/171L
  / subject:Subject? first:CourseNumber _ "/" _ second:CourseNumber {
      return combine("OR", [
        course(subject || "", first),
        course(subject || "", second)
      ]);
    }

  / subject:Subject? number:CourseNumber {
      return course(subject || "", number);
    }

ReviewMarker
  = value:$(
      "EXTERNAL_TRAINING_REVIEW"i
      / "EXPERIENCE_REVIEW"i
      / "MAJOR_REVIEW"i
      / "RELEVANT_BACKGROUND_REVIEW"i
      / "WAVEGUIDE_FAMILIARITY_REVIEW"i
      / "AFROTC_FIELD_TRAINING_REVIEW"i
      / "DH_OR_DL_REVIEW"i
      / "GPA_REVIEW"i
      / "ASSESSMENT_REVIEW"i
      / "PROJECT_REVIEW"i
      / "LEVEL_COURSE_REVIEW"i
      / "STANDING_REVIEW"i
    ) {
      return value;
    }

Subject
  = value:$([A-Za-z]+) _ {
      return value;
    }

CourseNumber
  = value:$([0-9]+ [A-Za-z]?) {
      return value.replace(/\s+/g, "");
    }

_ = [ \t\r\n]*
