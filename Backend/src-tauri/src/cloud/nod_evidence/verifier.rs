//! Trusted request scope and NOD evidence only. Never derive a permission from a proposal.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Action {
    Stop,
    List,
    Narrow,
    Read,
    Verify,
    Cite,
}

pub fn catalog(
    analyze: bool,
    count: usize,
    complete: Option<bool>,
    authorized: Option<bool>,
    current: Option<bool>,
) -> Action {
    if complete == Some(false) || count > 4 {
        return Action::Narrow;
    }
    if complete != Some(true) || count == 0 {
        return Action::Stop;
    }
    if !analyze {
        return Action::List;
    }
    if authorized == Some(true) && current == Some(true) {
        Action::Read
    } else {
        Action::Stop
    }
}

pub fn result(ranks: bool, checks: [Option<bool>; 3]) -> Action {
    if !ranks || checks.contains(&Some(false)) {
        Action::Stop
    } else if checks.contains(&None) {
        Action::Verify
    } else {
        Action::Cite
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scope_and_permission_are_independent() {
        let yes = Some(true);
        for permission in [None, Some(false), yes] {
            for lesson in [None, Some(false), yes] {
                assert_eq!(
                    catalog(true, 2, yes, permission, lesson) == Action::Read,
                    permission == yes && lesson == yes
                );
                assert_eq!(catalog(false, 2, yes, permission, lesson), Action::List);
            }
        }
        for n in [0, 5] {
            assert_ne!(catalog(true, n, yes, yes, yes), Action::Read);
        }
        for complete in [None, Some(false)] {
            assert_ne!(catalog(true, 1, complete, yes, yes), Action::Read);
        }
    }
    #[test]
    fn negative_check_dominates_pending() {
        for i in 0..3 {
            let mut checks = [Some(true); 3];
            assert_eq!(result(true, checks), Action::Cite);
            assert_eq!(result(false, checks), Action::Stop);
            checks[i] = None;
            assert_eq!(result(true, checks), Action::Verify);
            checks[(i + 1) % 3] = Some(false);
            assert_eq!(result(true, checks), Action::Stop);
        }
    }
}
